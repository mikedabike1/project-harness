#!/usr/bin/env python3
"""
Lightweight POSIX PTY bridge for interactive Claude Code CLI sessions.
- fd 0 (stdin): raw bytes written into the PTY master
- fd 1 (stdout): raw bytes read from the PTY master
- fd 3 (optional control pipe): newline-delimited JSON {"cols": 120, "rows": 36}
"""
import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios


def set_winsize(fd: int, rows: int, cols: int) -> None:
    rows = max(10, min(500, int(rows)))
    cols = max(20, min(1000, int(cols)))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def has_fd(fd: int) -> bool:
    try:
        os.fstat(fd)
        return True
    except OSError:
        return False


def apply_control_line(master_fd: int, child_pid: int, line: bytes) -> None:
    text = line.decode("utf-8", errors="ignore").strip()
    if not text:
        return
    try:
        msg = json.loads(text)
        cols = int(msg.get("cols", 120))
        rows = int(msg.get("rows", 36))
        set_winsize(master_fd, rows, cols)
        os.killpg(child_pid, signal.SIGWINCH)
    except Exception:
        pass


def main() -> int:
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: pty-bridge.py <command> [args...]\n")
        return 2

    cmd = sys.argv[1]
    args = sys.argv[1:]
    cols = int(os.environ.get("PTY_COLS", "120"))
    rows = int(os.environ.get("PTY_ROWS", "36"))
    ctrl_open = has_fd(3)

    master_fd, slave_fd = pty.openpty()
    set_winsize(master_fd, rows, cols)

    pid = os.fork()
    if pid == 0:
        try:
            os.close(master_fd)
            if ctrl_open:
                try:
                    os.close(3)
                except OSError:
                    pass
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            os.dup2(slave_fd, 0)
            os.dup2(slave_fd, 1)
            os.dup2(slave_fd, 2)
            if slave_fd > 2:
                os.close(slave_fd)
            os.environ.setdefault("TERM", "xterm-256color")
            os.environ.setdefault("COLORTERM", "truecolor")
            os.execvp(cmd, args)
        except FileNotFoundError:
            msg = (
                f"\x1b[1;31m[claude-error] Claude Code CLI binary '{cmd}' was not found on PATH.\x1b[0m\r\n"
                f"\x1b[2mInstall Claude Code (`npm install -g @anthropic-ai/claude-code` or `claude install`) "
                f"or set CLAUDE_BIN to its executable path.\x1b[0m\r\n"
            )
            os.write(2, msg.encode("utf-8"))
            os._exit(127)
        except PermissionError:
            msg = f"\x1b[1;31m[claude-error] Permission denied executing '{cmd}'.\x1b[0m\r\n"
            os.write(2, msg.encode("utf-8"))
            os._exit(126)
        except Exception as exc:
            msg = f"\x1b[1;31m[claude-error] Failed to start '{cmd}': {exc}\x1b[0m\r\n"
            os.write(2, msg.encode("utf-8"))
            os._exit(1)

    os.close(slave_fd)

    def forward_signal(signum, _frame):
        try:
            os.killpg(pid, signum)
        except OSError:
            pass

    signal.signal(signal.SIGTERM, forward_signal)
    signal.signal(signal.SIGINT, forward_signal)
    signal.signal(signal.SIGHUP, forward_signal)

    stdin_open = True
    ctrl_buf = b""

    while True:
        watch = [master_fd]
        if stdin_open:
            watch.append(0)
        if ctrl_open:
            watch.append(3)

        try:
            ready, _, _ = select.select(watch, [], [], 0.25)
        except InterruptedError:
            continue
        except OSError:
            break

        if master_fd in ready:
            try:
                chunk = os.read(master_fd, 16384)
                if not chunk:
                    break
                os.write(1, chunk)
            except OSError as exc:
                if exc.errno == errno.EIO:
                    break
                raise

        if stdin_open and 0 in ready:
            try:
                data = os.read(0, 4096)
                if not data:
                    stdin_open = False
                else:
                    os.write(master_fd, data)
            except OSError:
                stdin_open = False

        if ctrl_open and 3 in ready:
            try:
                cdata = os.read(3, 1024)
                if not cdata:
                    ctrl_open = False
                else:
                    ctrl_buf += cdata
                    while b"\n" in ctrl_buf:
                        line, ctrl_buf = ctrl_buf.split(b"\n", 1)
                        apply_control_line(master_fd, pid, line)
            except OSError:
                ctrl_open = False

    try:
        os.close(master_fd)
    except OSError:
        pass

    try:
        _, status = os.waitpid(pid, 0)
        if os.WIFEXITED(status):
            return os.WEXITSTATUS(status)
        if os.WIFSIGNALED(status):
            return 128 + os.WTERMSIG(status)
    except ChildProcessError:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
