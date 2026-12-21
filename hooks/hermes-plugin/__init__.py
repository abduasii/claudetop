"""Hermes Agent plugin that reports session lifecycle state to claudetop."""

from __future__ import annotations

import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Optional

_SESSIONS_DIR = Path.home() / ".claude" / "claudetop" / "sessions"
_CREDIT_RE = re.compile(
    r"credit balance|billing|usage limit|limit reached|rate.?limit|out of (extra )?usage|quota",
    re.IGNORECASE,
)
_TEST_RE = re.compile(
    r"\b(test|tests|jest|vitest|pytest|mocha|ava|tap|rspec|phpunit|ctest|unittest)\b|\bgo test\b|\bcargo test\b|\bnpm t\b",
    re.IGNORECASE,
)
_SHELL_TOOLS = {"terminal", "execute_code", "process", "bash", "powershell"}

_LOCK = threading.Lock()
_SESSIONS: dict[str, dict[str, Any]] = {}
_LAST_ERRORS: dict[str, str] = {}
_CACHED_CHAIN: Optional[list[str]] = None
_CHAIN_LOCK = threading.Lock()


def _sanitize_id(session_id: Any) -> str:
    cleaned = re.sub(r"[^\w-]", "", str(session_id or "default"))
    return cleaned or "default"


def _win32_process_chain() -> list[str]:
    """Walk parent PIDs on Windows using Toolhelp32Snapshot (fast, no PowerShell spawn)."""
    try:
        import ctypes
        from ctypes import wintypes

        TH32CS_SNAPPROCESS = 0x00000002

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.POINTER(ctypes.c_ulong)),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        kernel32 = ctypes.windll.kernel32
        snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if snap == ctypes.c_void_p(-1).value:
            return []
        try:
            procs: dict[int, tuple[int, str]] = {}
            entry = PROCESSENTRY32W()
            entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            ok = kernel32.Process32FirstW(snap, ctypes.byref(entry))
            while ok:
                procs[int(entry.th32ProcessID)] = (int(entry.th32ParentProcessID), str(entry.szExeFile))
                ok = kernel32.Process32NextW(snap, ctypes.byref(entry))
            chain: list[str] = []
            pid = os.getpid()
            for _ in range(25):
                if pid not in procs:
                    break
                ppid, name = procs[pid]
                chain.append(f"{pid}:{name}")
                if ppid == 0 or ppid == pid:
                    break
                pid = ppid
            return chain
        finally:
            kernel32.CloseHandle(snap)
    except Exception:
        return []


def _linux_process_chain() -> list[str]:
    chain: list[str] = []
    pid = os.getpid()
    for _ in range(25):
        if pid <= 1:
            break
        try:
            stat = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8")
            name = stat[stat.index("(") + 1 : stat.rindex(")")]
            ppid = int(stat[stat.rindex(")") + 2 :].split(" ")[1])
            chain.append(f"{pid}:{name}")
            pid = ppid
        except Exception:
            break
    return chain


def _process_chain() -> list[str]:
    global _CACHED_CHAIN
    with _CHAIN_LOCK:
        if _CACHED_CHAIN is not None:
            return _CACHED_CHAIN
        if os.name == "nt":
            _CACHED_CHAIN = _win32_process_chain()
        elif os.name == "posix" and Path("/proc").is_dir():
            _CACHED_CHAIN = _linux_process_chain()
        else:
            _CACHED_CHAIN = []
        return _CACHED_CHAIN


def _write_record(session_id: str, payload: dict[str, Any]) -> None:
    try:
        _SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
        target = _SESSIONS_DIR / f"hermes-{_sanitize_id(session_id)}.json"
        tmp = _SESSIONS_DIR / f"hermes-{_sanitize_id(session_id)}.{os.getpid()}.tmp"
        text = json.dumps(payload)
        tmp.write_text(text, encoding="utf-8")
        for _ in range(15):
            try:
                os.replace(tmp, target)
                return
            except OSError:
                time.sleep(0.015)
        tmp.unlink(missing_ok=True)
        target.write_text(text, encoding="utf-8")
    except Exception:
        pass


def _remove_record(session_id: str) -> None:
    try:
        target = _SESSIONS_DIR / f"hermes-{_sanitize_id(session_id)}.json"
        target.unlink(missing_ok=True)
    except Exception:
        pass


def _extract_command(args: Any) -> str:
    if isinstance(args, dict):
        for key in ("command", "code", "cmd"):
            val = args.get(key)
            if isinstance(val, str):
                return val
    return ""


def register(ctx) -> None:
    """Register lifecycle hooks with Hermes PluginContext."""

    def safe_cwd() -> str:
        try:
            cwd = ctx.session_cwd()
            if cwd:
                return str(cwd)
        except Exception:
            pass
        return os.getcwd()

    def state_for(session_id: str) -> dict[str, Any]:
        entry = _SESSIONS.get(session_id)
        if entry is None:
            now = int(time.time() * 1000)
            entry = {
                "agent": "hermes",
                "state": "idle",
                "event": "SessionStart",
                "cwd": safe_cwd(),
                "tool": "",
                "at": now,
                "taskStart": now,
                "prompts": 0,
                "errorStreak": 0,
                "testsFailed": False,
                "chain": _process_chain(),
            }
            _SESSIONS[session_id] = entry
        return entry

    def emit(session_id: str, **updates: Any) -> None:
        sid = str(session_id or "default")
        with _LOCK:
            entry = state_for(sid)
            entry.update(updates)
            entry["at"] = int(time.time() * 1000)
            if not entry.get("cwd"):
                entry["cwd"] = safe_cwd()
            payload = dict(entry)
        _write_record(sid, payload)

    def on_session_open(session_id: str = "", **_: Any) -> None:
        if session_id:
            emit(session_id, state="idle", event="SessionStart", tool="")

    def on_session_start(session_id: str = "", **_: Any) -> None:
        if session_id:
            emit(session_id, state="idle", event="SessionStart", tool="")

    def pre_llm_call(session_id: str = "", **_: Any) -> None:
        sid = str(session_id or "default")
        now = int(time.time() * 1000)
        with _LOCK:
            _LAST_ERRORS.pop(sid, None)
            entry = state_for(sid)
            entry["state"] = "working"
            entry["event"] = "UserPromptSubmit"
            entry["tool"] = ""
            entry["taskStart"] = now
            entry["prompts"] = 0
            entry["errorStreak"] = 0
            entry["testsFailed"] = False
            entry.pop("rageAt", None)
            entry["cwd"] = safe_cwd()
            entry["at"] = now
            payload = dict(entry)
        _write_record(sid, payload)

    def pre_tool_call(tool_name: str = "", session_id: str = "", **_: Any) -> None:
        emit(str(session_id or "default"), state="working", event="PreToolUse", tool=str(tool_name or ""))

    def post_tool_call(
        tool_name: str = "",
        args: Any = None,
        status: Any = None,
        error_type: Any = None,
        session_id: str = "",
        **_: Any,
    ) -> None:
        sid = str(session_id or "default")
        now = int(time.time() * 1000)
        cmd = _extract_command(args)
        is_test = str(tool_name or "").lower() in _SHELL_TOOLS and bool(_TEST_RE.search(cmd))
        failed = str(status or "").lower() in {"error", "failed", "blocked"} or bool(error_type)
        with _LOCK:
            entry = state_for(sid)
            entry["state"] = "working"
            entry["tool"] = str(tool_name or "")
            entry["at"] = now
            if failed:
                entry["event"] = "PostToolUseFailure"
                entry["errorStreak"] = int(entry.get("errorStreak", 0)) + 1
                if entry["errorStreak"] % 3 == 0:
                    entry["rageAt"] = now
                if is_test:
                    entry["testsFailed"] = True
            else:
                entry["event"] = "PostToolUse"
                entry["errorStreak"] = 0
                if is_test:
                    entry["testsFailed"] = False
            payload = dict(entry)
        _write_record(sid, payload)

    def on_human_input_request(session_id: str = "", **_: Any) -> None:
        sid = str(session_id or "default")
        with _LOCK:
            entry = state_for(sid)
            entry["state"] = "waiting"
            entry["event"] = "Notification"
            entry["prompts"] = int(entry.get("prompts", 0)) + 1
            entry["at"] = int(time.time() * 1000)
            payload = dict(entry)
        _write_record(sid, payload)

    def on_human_input_resolved(session_id: str = "", **_: Any) -> None:
        sid = str(session_id or "default")
        with _LOCK:
            entry = state_for(sid)
            if entry.get("state") == "waiting":
                entry["state"] = "working"
                entry["event"] = "PostToolUse"
                entry["at"] = int(time.time() * 1000)
                payload = dict(entry)
            else:
                payload = None
        if payload is not None:
            _write_record(sid, payload)

    def api_request_error(
        error: Any = None, error_message: str = "", session_id: str = "", **_: Any
    ) -> None:
        sid = str(session_id or "default")
        msg = str(error_message or error or "")
        if msg:
            with _LOCK:
                _LAST_ERRORS[sid] = msg

    def agent_loop_stopped(session_id: str = "", session_key: str = "", **_: Any) -> None:
        sid = str(session_id or session_key or "default")
        emit(sid, state="done", event="Stop", tool="")

    def on_session_end(
        session_id: str = "",
        failed: bool = False,
        turn_exit_reason: Any = "",
        **_: Any,
    ) -> None:
        sid = str(session_id or "default")
        with _LOCK:
            last_err = _LAST_ERRORS.pop(sid, "")
        if failed:
            err_text = f"{last_err} {turn_exit_reason}"
            next_state = "nocredit" if _CREDIT_RE.search(err_text) else "error"
            emit(sid, state=next_state, event="StopFailure", tool="")
        else:
            emit(sid, state="done", event="Stop", tool="")

    def on_session_delete(session_id: str = "", **_: Any) -> None:
        if session_id:
            with _LOCK:
                _SESSIONS.pop(str(session_id), None)
            _remove_record(str(session_id))

    for hook_name, fn in (
        ("on_session_open", on_session_open),
        ("on_session_start", on_session_start),
        ("pre_llm_call", pre_llm_call),
        ("pre_tool_call", pre_tool_call),
        ("post_tool_call", post_tool_call),
        ("on_human_input_request", on_human_input_request),
        ("on_human_input_resolved", on_human_input_resolved),
        ("api_request_error", api_request_error),
        ("agent_loop_stopped", agent_loop_stopped),
        ("on_session_end", on_session_end),
        ("on_session_delete", on_session_delete),
    ):
        ctx.register_hook(hook_name, fn)
