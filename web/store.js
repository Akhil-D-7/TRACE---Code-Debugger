/* ==========================================================================
   TRACE — single front-end store
   Zero-dependency reducer store. Session transitions carry a generation token
   so late responses from an invalidated run can never update the board, the
   test case list, or the editor diagnostics.
   ========================================================================== */

function cloneSets(sets) {
  return {
    leetcode: {
      items: [...(sets?.leetcode?.items || [])],
      active: sets?.leetcode?.active || 0,
    },
    standard: {
      items: [...(sets?.standard?.items || [])],
      active: sets?.standard?.active || 0,
    },
  };
}

export function initialState(seed = {}) {
  return {
    theme: seed.theme === 'light' ? 'light' : 'dark',
    executionMode: seed.executionMode === 'standard' ? 'standard' : 'leetcode',
    testcaseSets: cloneSets(seed.testcaseSets),
    session: {
      id: null,
      mode: 'editing',
      status: 'idle',
      busy: false,
      stopped: false,
      runKind: null,
      runToken: 0,
      lastRun: null,
      trace: [],
      traceIndex: -1,
      historyMode: false,
      viewState: null,
    },
    diagnostics: { items: [], activeIndex: 0 },
    submit: { running: false, results: [], summary: null },
  };
}

const emptySessionRun = {
  id: null,
  busy: false,
  stopped: false,
  runKind: null,
  trace: [],
  traceIndex: -1,
  historyMode: false,
  viewState: null,
};

function activeSet(state) {
  return state.testcaseSets[state.executionMode];
}

function updateActiveSet(state, updater) {
  const set = activeSet(state);
  const nextSet = updater(set);
  return {
    ...state,
    testcaseSets: {
      ...state.testcaseSets,
      [state.executionMode]: nextSet,
    },
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function updateSession(state, patch) {
  return { ...state, session: { ...state.session, ...patch } };
}

function tokenMatches(state, action) {
  return action.token == null || action.token === state.session.runToken;
}

function pushSnapshot(session, snapshot) {
  if (!snapshot) return session;
  let trace = session.trace;
  if (session.traceIndex < trace.length - 1) trace = trace.slice(0, session.traceIndex + 1);
  if (trace[trace.length - 1] !== snapshot) trace = [...trace, snapshot];
  return {
    ...session,
    trace,
    traceIndex: trace.length - 1,
    historyMode: false,
    viewState: snapshot,
  };
}

export function reducer(state, action) {
  switch (action.type) {
    case 'HYDRATE':
      return {
        ...state,
        theme: action.theme === 'light' ? 'light' : 'dark',
        executionMode: action.executionMode === 'standard' ? 'standard' : 'leetcode',
        testcaseSets: cloneSets(action.testcaseSets),
        diagnostics: { items: [], activeIndex: 0 },
        submit: { running: false, results: [], summary: null },
      };

    case 'THEME_SET':
      return { ...state, theme: action.theme === 'light' ? 'light' : 'dark' };

    case 'EXECUTION_MODE_SET': {
      const mode = action.mode === 'standard' ? 'standard' : 'leetcode';
      if (mode === state.executionMode) return state;
      return {
        ...state,
        executionMode: mode,
        diagnostics: { items: [], activeIndex: 0 },
        submit: { running: false, results: [], summary: null },
        session: {
          ...state.session,
          ...emptySessionRun,
          mode: 'editing',
          status: 'idle',
          runToken: state.session.runToken + 1,
          lastRun: null,
        },
      };
    }

    case 'TESTCASE_SET': {
      const items = Array.isArray(action.items) ? action.items : [];
      const active = clamp(Number.isInteger(action.active) ? action.active : 0, 0, Math.max(0, items.length - 1));
      return updateActiveSet(state, () => ({ items, active }));
    }

    case 'TESTCASE_SELECT': {
      const set = activeSet(state);
      const index = clamp(action.index, 0, Math.max(0, set.items.length - 1));
      if (index === set.active && action.force !== true) return state;
      return updateActiveSet(state, (s) => ({ ...s, active: index }));
    }

    case 'TESTCASE_ADD': {
      if (!action.tc) return state;
      return updateActiveSet(state, (s) => ({
        items: [...s.items, action.tc],
        active: s.items.length,
      }));
    }

    case 'TESTCASE_UPDATE': {
      return updateActiveSet(state, (s) => {
        const idx = action.index;
        if (!s.items[idx]) return s;
        const items = s.items.slice();
        items[idx] = { ...items[idx], ...action.patch };
        return { ...s, items };
      });
    }

    case 'TESTCASE_DELETE': {
      return updateActiveSet(state, (s) => {
        if (s.items.length <= 1) return s;
        const idx = clamp(action.index, 0, s.items.length - 1);
        if (idx !== action.index) return s;
        const items = s.items.slice();
        items.splice(idx, 1);
        const nextActive = s.active > idx ? s.active - 1 : clamp(s.active, 0, items.length - 1);
        return { items, active: nextActive };
      });
    }

    case 'TESTCASE_STATUS': {
      return updateActiveSet(state, (s) => {
        const tc = s.items[action.index];
        if (!tc) return s;
        const items = s.items.slice();
        items[action.index] = { ...tc, ...action.patch };
        return { ...s, items };
      });
    }

    case 'TESTCASE_CLEAR_STATUSES': {
      return updateActiveSet(state, (s) => ({
        ...s,
        items: s.items.map((tc) => ({
          ...tc,
          status: null,
          actual: null,
          message: '',
          exitCode: null,
        })),
      }));
    }

    case 'DIAGNOSTICS_SET': {
      const items = Array.isArray(action.items) ? action.items : [];
      const activeIndex = clamp(action.activeIndex || 0, 0, Math.max(0, items.length - 1));
      return { ...state, diagnostics: { items, activeIndex } };
    }

    case 'DIAGNOSTIC_SELECT': {
      const count = state.diagnostics.items.length;
      if (!count) return state;
      const activeIndex = clamp(action.index, 0, count - 1);
      if (activeIndex === state.diagnostics.activeIndex) return state;
      return { ...state, diagnostics: { ...state.diagnostics, activeIndex } };
    }

    case 'SESSION_BEGIN': {
      const token = state.session.runToken + 1;
      return {
        ...state,
        diagnostics: { items: [], activeIndex: 0 },
        submit: action.runKind === 'submit'
          ? { running: true, results: [], summary: null }
          : { running: false, results: [], summary: null },
        session: {
          id: null,
          busy: true,
          stopped: false,
          runKind: action.runKind || 'debug',
          runToken: token,
          lastRun: action.lastRun || null,
          trace: [],
          traceIndex: -1,
          historyMode: false,
          viewState: null,
          mode: action.lock ? 'debugging' : 'editing',
          status: 'running',
        },
      };
    }

    case 'SESSION_ATTACH': {
      if (!tokenMatches(state, action)) return state;
      const snapshot = action.state || null;
      let session = {
        ...state.session,
        id: action.sessionId || null,
        viewState: snapshot,
      };
      if (snapshot) session = pushSnapshot(session, snapshot);
      if (snapshot?.status) session.status = snapshot.status;
      return { ...state, session };
    }

    case 'SESSION_PUSH': {
      if (!tokenMatches(state, action)) return state;
      if (!action.state) return state;
      let session = pushSnapshot(state.session, action.state);
      session.status = action.state.status || session.status;
      if (action.dispose) {
        session.id = null;
        session.busy = false;
      }
      return { ...state, session };
    }

    case 'SESSION_ACTION_BEGIN': {
      if (!tokenMatches(state, action)) return state;
      return updateSession(state, { busy: true, status: 'running' });
    }

    case 'SESSION_END': {
      if (!tokenMatches(state, action)) return state;
      const session = state.session;
      const lastSnapshot = session.viewState || session.trace[session.trace.length - 1] || null;
      return updateSession(state, {
        id: null,
        busy: false,
        // Detaching the transport must never detach the final renderable
        // snapshot. A genuinely new run uses SESSION_BEGIN/INVALIDATE.
        viewState: lastSnapshot,
      });
    }

    case 'SESSION_BUSY': {
      return updateSession(state, { busy: !!action.busy });
    }

    case 'SESSION_ID_SET': {
      return updateSession(state, { id: action.id || null });
    }

    case 'SESSION_STOPPED_FLAG': {
      return updateSession(state, { stopped: !!action.stopped });
    }

    case 'LAST_RUN_SET': {
      return updateSession(state, { lastRun: action.lastRun || null });
    }

    case 'VIEW_STATE_SET': {
      return updateSession(state, { viewState: action.state || null });
    }

    case 'SESSION_TRACE_RESET': {
      return updateSession(state, {
        trace: [],
        traceIndex: -1,
        historyMode: false,
        viewState: null,
      });
    }

    case 'SESSION_MODE': {
      return updateSession(state, { mode: action.mode === 'debugging' ? 'debugging' : 'editing' });
    }

    case 'SESSION_STATUS': {
      return updateSession(state, { status: action.status || 'idle' });
    }

    case 'SESSION_STOPPED': {
      if (!tokenMatches(state, action)) return state;
      return updateSession(state, {
        id: null,
        busy: false,
        stopped: true,
        status: 'stopped',
      });
    }

    case 'HISTORY_MOVE': {
      const count = state.session.trace.length;
      if (!count) return state;
      const idx = clamp(action.index, 0, count - 1);
      const atLive = idx >= count - 1;
      return updateSession(state, {
        traceIndex: idx,
        historyMode: !atLive,
        viewState: state.session.trace[idx],
      });
    }

    case 'SESSION_INVALIDATE': {
      return {
        ...state,
        diagnostics: { items: [], activeIndex: 0 },
        submit: { running: false, results: [], summary: null },
        session: {
          ...state.session,
          ...emptySessionRun,
          mode: 'editing',
          status: 'idle',
          runToken: state.session.runToken + 1,
          lastRun: null,
        },
      };
    }

    case 'SESSION_EDIT': {
      return {
        ...state,
        diagnostics: { items: [], activeIndex: 0 },
        submit: { running: false, results: [], summary: null },
        session: {
          ...state.session,
          ...emptySessionRun,
          mode: 'editing',
          status: 'idle',
          runToken: state.session.runToken + 1,
          lastRun: null,
        },
      };
    }

    case 'SESSION_FAIL': {
      if (!tokenMatches(state, action)) return state;
      return updateSession(state, {
        busy: false,
        status: 'error',
        ...(action.clearId ? { id: null } : {}),
        ...(action.unlock ? { mode: 'editing' } : {}),
      });
    }

    case 'SUBMIT_PROGRESS': {
      if (action.token != null && action.token !== state.session.runToken) return state;
      return {
        ...state,
        submit: {
          ...state.submit,
          results: [...state.submit.results, action.result],
        },
      };
    }

    case 'SUBMIT_END': {
      if (action.token != null && action.token !== state.session.runToken) return state;
      let session = { ...state.session, busy: false, runKind: null };
      if (action.summary) {
        session.status = action.summary.verdict === 'Accepted'
          ? 'finished'
          : action.summary.verdict === 'Wrong Answer' || action.summary.verdict === 'Runtime Error'
            ? 'error'
            : 'finished';
      }
      if (action.state) {
        // The last executed case is shown on the board; the report above keeps
        // every visible case's verdict.
        session = { ...pushSnapshot(session, action.state), id: null };
      }
      return {
        ...state,
        submit: {
          running: false,
          results: state.submit.results,
          summary: action.summary || null,
        },
        session,
      };
    }

    case 'SUBMIT_CLEAR':
      return {
        ...state,
        submit: { running: false, results: [], summary: null },
      };

    default:
      return state;
  }
}

export function createStore(seed) {
  let state = initialState(seed);
  const listeners = new Set();

  return {
    getState: () => state,
    dispatch(action) {
      if (!action || typeof action.type !== 'string') return state;
      const next = reducer(state, action);
      if (next !== state) {
        state = next;
        for (const listener of listeners) {
          try { listener(state, action); } catch (e) { console.error(e); }
        }
      }
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
