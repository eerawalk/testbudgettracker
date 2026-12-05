"""Przelaczanie okna dashboardu na wierzch po zebraniu danych XTB (tylko Windows).

Problem: strona nie moze sama podniesc swojej karty/okna - `window.focus()`
i `window.opener.focus()` sa blokowane przez przegladarke, a `window.close()`
dziala tylko dla kart otwartych przez window.open. Efekt: po AUTO-zebraniu
zostajesz na karcie xStation i musisz klikac karte dashboardu recznie.

Rozwiazanie: robi to lokalny serwer dashboardu (proces w tej samej sesji co
przegladarka) przez Win32 API:
  1. jesli okno przegladarki jest na wierzchu, a jego karta to nie dashboard,
  2. Ctrl+Tab w kolko (max max_tabs) az tytul okna wskaze dashboard,
  3. przy porazce wraca na karte, od ktorej zaczal.

Bezpieczenstwo zachowania: gdy na wierzchu jest inne okno niz przegladarka
(np. Excel, terminal), funkcja NIE kradnie fokusu (chyba ze force=True).

Brak zaleznosci zewnetrznych. Na systemach innych niz Windows modul jest
importowalny i zwraca {'focused': False, 'reason': 'not_windows'}.
"""
from __future__ import annotations

import sys
import threading
import time
from datetime import date, datetime

_IS_WINDOWS = sys.platform == "win32"

# Fragmenty tytulu karty/okna dashboardu (male litery).
DASHBOARD_TITLE_MARKERS = ("finance dashboard", "localhost:8000", "127.0.0.1:8000")
# Brave / Edge / Chrome uzywaja tej samej klasy okna.
BROWSER_WINDOW_CLASS = "Chrome_WidgetWin_1"

_auto_lock = threading.Lock()
_last_auto_focus = 0.0
AUTO_COOLDOWN_SEC = 90.0


def is_dashboard_title(title: str) -> bool:
    """True, gdy tytul okna/karty wskazuje dashboard Fable."""
    if not isinstance(title, str):
        return False
    low = title.lower()
    return any(marker in low for marker in DASHBOARD_TITLE_MARKERS)


def _snapshot_is_fresh_xtb(snapshot: dict, today: date | None = None) -> bool:
    """True, gdy snapshot pochodzi z XTB i ma dzisiejsza date."""
    if not isinstance(snapshot, dict):
        return False
    source = snapshot.get("xtb_source")
    if not source or "xtb" not in str(source).lower():
        return False
    raw_date = snapshot.get("date")
    if not isinstance(raw_date, str) or len(raw_date) < 10:
        return False
    try:
        dt = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
    except ValueError:
        return False
    if dt.tzinfo is not None:
        dt = dt.astimezone()
    return dt.date() == (today or date.today())


def payload_has_fresh_xtb_snapshot(payload: dict) -> bool:
    """Sprawdza ostatni snapshot w payloadzie /api/app_state."""
    if not isinstance(payload, dict):
        return False
    snapshots = payload.get("snapshots")
    if not isinstance(snapshots, list) or not snapshots:
        return False
    return _snapshot_is_fresh_xtb(snapshots[-1])


if _IS_WINDOWS:
    import ctypes
    from ctypes import wintypes

    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    _WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    _user32.EnumWindows.argtypes = [_WNDENUMPROC, wintypes.LPARAM]
    _user32.EnumWindows.restype = wintypes.BOOL
    _user32.IsWindowVisible.argtypes = [wintypes.HWND]
    _user32.IsWindowVisible.restype = wintypes.BOOL
    _user32.IsIconic.argtypes = [wintypes.HWND]
    _user32.IsIconic.restype = wintypes.BOOL
    _user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    _user32.GetWindowTextW.restype = ctypes.c_int
    _user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    _user32.GetClassNameW.restype = ctypes.c_int
    _user32.GetForegroundWindow.restype = wintypes.HWND
    _user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _user32.ShowWindow.restype = wintypes.BOOL
    _user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    _user32.SetForegroundWindow.restype = wintypes.BOOL
    _user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    _user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    _user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
    _user32.AttachThreadInput.restype = wintypes.BOOL
    _user32.keybd_event.argtypes = [ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_uint, ctypes.c_size_t]
    _user32.keybd_event.restype = None
    _kernel32.GetCurrentThreadId.restype = wintypes.DWORD

    _SW_RESTORE = 9
    _VK_CONTROL = 0x11
    _VK_SHIFT = 0x10
    _VK_TAB = 0x09
    _KEYEVENTF_KEYUP = 0x0002

    def _window_title(hwnd) -> str:
        length = _user32.GetWindowTextLengthW(hwnd) if hasattr(_user32, "GetWindowTextLengthW") else 512
        buf = ctypes.create_unicode_buffer(max(512, length + 1))
        _user32.GetWindowTextW(hwnd, buf, len(buf))
        return buf.value

    def _window_class(hwnd) -> str:
        buf = ctypes.create_unicode_buffer(256)
        _user32.GetClassNameW(hwnd, buf, len(buf))
        return buf.value

    def _browser_windows() -> list[tuple[int, str]]:
        found: list[tuple[int, str]] = []

        def _callback(hwnd, _lparam):
            if not _user32.IsWindowVisible(hwnd):
                return True
            if _window_class(hwnd) != BROWSER_WINDOW_CLASS:
                return True
            title = _window_title(hwnd)
            if title:
                found.append((int(hwnd), title))
            return True

        _user32.EnumWindows(_WNDENUMPROC(_callback), 0)
        return found

    def _activate(hwnd) -> None:
        if _user32.IsIconic(hwnd):
            _user32.ShowWindow(hwnd, _SW_RESTORE)
        fg = _user32.GetForegroundWindow()
        fg_tid = _user32.GetWindowThreadProcessId(fg, None) if fg else 0
        cur_tid = _kernel32.GetCurrentThreadId()
        attached = False
        try:
            if fg_tid and fg_tid != cur_tid:
                attached = bool(_user32.AttachThreadInput(cur_tid, fg_tid, True))
            _user32.SetForegroundWindow(hwnd)
            _user32.BringWindowToTop(hwnd) if hasattr(_user32, "BringWindowToTop") else None
        finally:
            if attached:
                _user32.AttachThreadInput(cur_tid, fg_tid, False)
        time.sleep(0.2)

    def _press_ctrl_tab(backwards: bool = False) -> None:
        _user32.keybd_event(_VK_CONTROL, 0, 0, 0)
        if backwards:
            _user32.keybd_event(_VK_SHIFT, 0, 0, 0)
        _user32.keybd_event(_VK_TAB, 0, 0, 0)
        time.sleep(0.05)
        _user32.keybd_event(_VK_TAB, 0, _KEYEVENTF_KEYUP, 0)
        if backwards:
            _user32.keybd_event(_VK_SHIFT, 0, _KEYEVENTF_KEYUP, 0)
        _user32.keybd_event(_VK_CONTROL, 0, _KEYEVENTF_KEYUP, 0)


def focus_dashboard(force: bool = False, max_tabs: int = 25, delay: float = 0.35) -> dict:
    """Podnosi karte dashboardu na wierzch. Zwraca slownik diagnostyczny.

    force=True pomija warunek "na wierzchu musi byc przegladarka" (uzywane
    przez nocny harmonogram, gdy ekran jest zablokowany).
    """
    if not _IS_WINDOWS:
        return {"focused": False, "reason": "not_windows"}

    windows = _browser_windows()
    if not windows:
        return {"focused": False, "reason": "no_browser_window"}

    fg = _user32.GetForegroundWindow()
    fg_hwnd = int(fg) if fg else 0
    browser_handles = {hwnd for hwnd, _ in windows}

    # 1) Dashboard jest juz widoczny w ktoryms oknie przegladarki.
    for hwnd, title in windows:
        if is_dashboard_title(title):
            if hwnd == fg_hwnd:
                return {"focused": True, "reason": "already", "title": title}
            _activate(hwnd)
            return {"focused": True, "reason": "window_raised", "title": title}

    # 2) Nie kradniemy fokusu, gdy patrzysz na cos innego niz przegladarke.
    if fg_hwnd not in browser_handles and not force:
        return {"focused": False, "reason": "foreground_not_browser"}

    hwnd = fg_hwnd if fg_hwnd in browser_handles else windows[0][0]
    _activate(hwnd)

    start_title = _window_title(hwnd)
    seen = {start_title}
    pressed = 0
    try:
        while pressed < max_tabs:
            _press_ctrl_tab()
            pressed += 1
            time.sleep(delay)
            title = _window_title(hwnd)
            if is_dashboard_title(title):
                return {"focused": True, "reason": "tab_switch", "tabs": pressed, "title": title}
            if title in seen:
                break
            seen.add(title)
    finally:
        if pressed and not is_dashboard_title(_window_title(hwnd)):
            # Nie znaleziono - wracamy na karte, od ktorej zaczelismy.
            for _ in range(pressed):
                _press_ctrl_tab(backwards=True)
                time.sleep(0.15)

    # 3) Moze dashboard jest w innym oknie przegladarki (tytul zmienil sie w trakcie).
    for other_hwnd, title in _browser_windows():
        if is_dashboard_title(title):
            _activate(other_hwnd)
            return {"focused": True, "reason": "other_window", "title": title}

    return {"focused": False, "reason": "tab_not_found", "tabs": pressed}


def maybe_focus_after_snapshot(payload: dict, delay: float = 2.5) -> bool:
    """Po zapisie snapshotu z XTB uruchamia (raz, w watku) powrot na dashboard."""
    global _last_auto_focus
    if not _IS_WINDOWS:
        return False
    if not payload_has_fresh_xtb_snapshot(payload):
        return False
    now = time.time()
    with _auto_lock:
        if now - _last_auto_focus < AUTO_COOLDOWN_SEC:
            return False
        _last_auto_focus = now

    def _worker():
        try:
            time.sleep(delay)
            result = focus_dashboard()
            print(f"[focus] powrot na dashboard: {result}")
        except Exception as exc:  # pragma: no cover - diagnostyka
            print(f"[-] focus dashboard: {exc}")

    threading.Thread(target=_worker, daemon=True).start()
    return True
