import { useCallback, useEffect, useState } from 'react';
import {
  fetchClaudeSessions,
  startClaudeSession,
  stopClaudeSession,
} from '../api/client';
import type { ClaudeSessionSummary, TaskStatus } from '../types/domain';

export function useClaudeSessions() {
  const [sessionsByTaskId, setSessionsByTaskId] = useState<
    Record<string, ClaudeSessionSummary>
  >({});

  const applySessionList = useCallback((list: ClaudeSessionSummary[]) => {
    const next: Record<string, ClaudeSessionSummary> = {};
    for (const s of list) {
      next[String(s.taskId)] = s;
    }
    setSessionsByTaskId(next);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void fetchClaudeSessions()
      .then((list) => {
        if (!cancelled) applySessionList(list);
      })
      .catch(() => {
        // Ignore initial fetch errors while workspace initializes
      });

    const source = new EventSource('/api/claude/events');

    source.addEventListener('init', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          sessions?: ClaudeSessionSummary[];
        };
        if (!cancelled && payload.sessions) {
          applySessionList(payload.sessions);
        }
      } catch {
        // Ignore malformed payload
      }
    });

    source.addEventListener('session_updated', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          session?: ClaudeSessionSummary;
        };
        if (!cancelled && payload.session) {
          const session = payload.session;
          setSessionsByTaskId((prev) => ({
            ...prev,
            [String(session.taskId)]: session,
          }));
        }
      } catch {
        // Ignore malformed payload
      }
    });

    source.addEventListener('session_removed', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { taskId?: string };
        if (!cancelled && payload.taskId) {
          setSessionsByTaskId((prev) => {
            const copy = { ...prev };
            delete copy[String(payload.taskId)];
            return copy;
          });
        }
      } catch {
        // Ignore malformed payload
      }
    });

    return () => {
      cancelled = true;
      source.close();
    };
  }, [applySessionList]);

  const startSession = useCallback(
    async (
      taskId: number | string,
      options: { forceFresh?: boolean; stage?: TaskStatus } = {}
    ) => {
      const session = await startClaudeSession(taskId, options);
      setSessionsByTaskId((prev) => ({
        ...prev,
        [String(session.taskId)]: session,
      }));
      return session;
    },
    []
  );

  const stopSession = useCallback(async (taskId: number | string) => {
    const session = await stopClaudeSession(taskId);
    if (session) {
      setSessionsByTaskId((prev) => ({
        ...prev,
        [String(session.taskId)]: session,
      }));
    }
    return session;
  }, []);

  return {
    sessionsByTaskId,
    startSession,
    stopSession,
  };
}
