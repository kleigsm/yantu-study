/* 研途 · 考研学习台
 * 本地优先：所有数据保存在浏览器 localStorage，可导出/导入 JSON 备份。
 * 下一阶段会在这一数据层之上接 Supabase 同步。
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'yantu-state-v1';
  const APP_VERSION = 1;
  const BASE_TITLE = '研途 · 考研学习台';
  const DEFAULT_EXAM_DATE = '2027-12-25';
  const DEFAULT_GOAL_MIN = 480;
  const INTERVALS = [0, 1, 3, 7, 14, 30, 60, 120];
  const TYPES = ['错题', '知识点', '公式'];
  const AI_FIELD_ALIASES = {
    '标题': 'title',
    '科目': 'subject',
    '类型': 'type',
    '章节': 'chapter',
    '来源': 'source',
    '错因': 'errorType',
    '一句话要点': 'answer',
    '答案要点': 'answer',
    '要点': 'answer',
    '笔记链接': 'link',
    '链接': 'link'
  };
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const SUBJECTS = [
    { id: 'math-gaoshu', name: '数二·高数', short: '高数', color: '#4f7cff' },
    { id: 'math-xiandai', name: '数二·线代', short: '线代', color: '#8b5cf6' },
    { id: '408-ds', name: '408·数据结构', short: '数据结构', color: '#10b981' },
    { id: '408-co', name: '408·计组', short: '计组', color: '#f59e0b' },
    { id: '408-os', name: '408·操作系统', short: '操作系统', color: '#ef4444' },
    { id: '408-cn', name: '408·计网', short: '计网', color: '#06b6d4' },
    { id: 'english', name: '英语', short: '英语', color: '#84cc16' },
    { id: 'politics', name: '政治', short: '政治', color: '#d946ef' }
  ];
  const SUBJECT_MAP = Object.fromEntries(SUBJECTS.map((s) => [s.id, s]));
  const FALLBACK_SUBJECT = { id: 'other', name: '其他', short: '其他', color: '#9ca3af' };

  /* ---------------- helpers ---------------- */

  const pad2 = (n) => String(n).padStart(2, '0');

  function dateStr(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseDate(s) {
    const [y, m, d] = String(s || '').split('-').map(Number);
    return new Date(y || 1970, (m || 1) - 1, d || 1);
  }

  function addDays(s, n) {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return dateStr(d);
  }

  function todayStr() {
    return dateStr(new Date());
  }

  function isValidDate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(parseDate(s).getTime());
  }

  function diffDays(a, b) {
    return Math.round((parseDate(b) - parseDate(a)) / 86400000);
  }

  function prettyDate(s) {
    const d = parseDate(s);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function fullDateCN(d) {
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 · ${WEEKDAYS[d.getDay()]}`;
  }

  function fmtMinutes(m) {
    m = Math.max(0, Math.round(Number(m) || 0));
    if (m < 60) return `${m} 分钟`;
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return mm ? `${h} 小时 ${mm} 分钟` : `${h} 小时`;
  }

  function fmtElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function safeUrl(raw) {
    const v = String(raw || '').trim();
    if (/^https?:\/\//i.test(v) || /^obsidian:\/\//i.test(v)) return v;
    return '';
  }

  function uid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function subjectOf(id) {
    return SUBJECT_MAP[id] || FALLBACK_SUBJECT;
  }

  function sumMinutes(list) {
    return list.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
  }

  function sessionDate(s) {
    if (isValidDate(s.date)) return s.date;
    if (s.createdAt) return dateStr(new Date(s.createdAt));
    return todayStr();
  }

  /* ---------------- state ---------------- */

  function defaultState() {
    return {
      version: APP_VERSION,
      settings: { examDate: DEFAULT_EXAM_DATE, dailyGoalMinutes: DEFAULT_GOAL_MIN },
      sessions: [],
      tasks: [],
      reviews: [],
      logs: {},
      activeTimer: null,
      updatedAt: Date.now()
    };
  }

  function normalizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

    const s = { ...base, ...raw };
    s.version = APP_VERSION;
    s.settings = {
      examDate: isValidDate(raw.settings && raw.settings.examDate)
        ? raw.settings.examDate
        : DEFAULT_EXAM_DATE,
      dailyGoalMinutes: (() => {
        const g = Number(raw.settings && raw.settings.dailyGoalMinutes);
        return Number.isFinite(g) && g >= 30 && g <= 1440 ? Math.round(g) : DEFAULT_GOAL_MIN;
      })()
    };

    s.sessions = (Array.isArray(raw.sessions) ? raw.sessions : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({
        id: String(x.id || uid()),
        subjectId: String(x.subjectId || SUBJECTS[0].id),
        date: isValidDate(x.date) ? x.date : (x.createdAt ? dateStr(new Date(x.createdAt)) : todayStr()),
        minutes: Math.max(0, Math.round(Number(x.minutes) || 0)),
        taskId: String(x.taskId || ''),
        note: String(x.note || ''),
        manual: !!x.manual,
        createdAt: Number(x.createdAt) || Date.now(),
        startedAt: x.startedAt || null,
        endedAt: x.endedAt || null
      }))
      .filter((x) => x.minutes > 0);

    s.tasks = (Array.isArray(raw.tasks) ? raw.tasks : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({
        id: String(x.id || uid()),
        title: String(x.title || '').slice(0, 200),
        subjectId: String(x.subjectId || SUBJECTS[0].id),
        date: isValidDate(x.date) ? x.date : todayStr(),
        done: !!x.done,
        doneAt: Number(x.doneAt) || null,
        createdAt: Number(x.createdAt) || Date.now()
      }))
      .filter((x) => x.title);

    s.reviews = (Array.isArray(raw.reviews) ? raw.reviews : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({
        id: String(x.id || uid()),
        title: String(x.title || '未命名条目'),
        subjectId: String(x.subjectId || SUBJECTS[0].id),
        type: TYPES.includes(x.type) ? x.type : '错题',
        chapter: String(x.chapter || ''),
        source: String(x.source || ''),
        errorType: String(x.errorType || ''),
        answer: String(x.answer || ''),
        link: String(x.link || ''),
        stage: Math.max(0, Math.min(INTERVALS.length - 1, Math.round(Number(x.stage) || 0))),
        due: isValidDate(x.due) ? x.due : todayStr(),
        lastReviewed: isValidDate(x.lastReviewed) ? x.lastReviewed : null,
        reviewCount: Math.max(0, Math.round(Number(x.reviewCount) || 0)),
        lastGrade: x.lastGrade || null,
        createdAt: Number(x.createdAt) || Date.now(),
        updatedAt: Number(x.updatedAt) || Date.now()
      }));

    s.logs = {};
    if (raw.logs && typeof raw.logs === 'object' && !Array.isArray(raw.logs)) {
      Object.entries(raw.logs).forEach(([day, log]) => {
        if (isValidDate(day) && log && typeof log === 'object') {
          s.logs[day] = {
            problem: String(log.problem || ''),
            tomorrow: String(log.tomorrow || ''),
            updatedAt: Number(log.updatedAt) || null
          };
        }
      });
    }

    s.activeTimer = null;
    if (raw.activeTimer && typeof raw.activeTimer === 'object') {
      const t = raw.activeTimer;
      if (SUBJECT_MAP[t.subjectId]) {
        s.activeTimer = {
          subjectId: t.subjectId,
          taskId: String(t.taskId || ''),
          startedAt: t.startedAt || null,
          elapsedMs: Math.max(0, Number(t.elapsedMs) || 0)
        };
      }
    }

    s.updatedAt = Number(raw.updatedAt) || Date.now();
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return normalizeState(raw ? JSON.parse(raw) : null);
    } catch (err) {
      console.warn('读取本地数据失败，已使用空数据启动', err);
      return normalizeState(null);
    }
  }

  function saveState() {
    state.updatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error(err);
      showToast('保存失败：浏览器存储不可用或已满，请先导出备份');
    }
  }

  let state = loadState();

  const ui = {
    revealed: new Set(),
    reviewTab: 'due',
    editingReviewId: null,
    logDate: null,
    timerSubjectId: null,
    timerTaskId: '',
    aiFullNote: '',
    lastDay: todayStr()
  };

  /* ---------------- elements ---------------- */

  const byId = (id) => document.getElementById(id);
  const els = {
    examCountdown: byId('exam-countdown'),
    todayDate: byId('today-date'),
    timerStatus: byId('timer-status'),
    timerDisplay: byId('timer-display'),
    timerSubjects: byId('timer-subjects'),
    timerTask: byId('timer-task'),
    timerToggle: byId('timer-toggle'),
    timerStop: byId('timer-stop'),
    manualForm: byId('manual-form'),
    manualSubject: byId('manual-subject'),
    manualMinutes: byId('manual-minutes'),
    manualDate: byId('manual-date'),
    manualNote: byId('manual-note'),
    taskCount: byId('task-count'),
    taskForm: byId('task-form'),
    taskInput: byId('task-input'),
    taskSubject: byId('task-subject'),
    taskList: byId('task-list'),
    todayOverview: byId('today-overview'),
    logDate: byId('log-date'),
    logProblem: byId('log-problem'),
    logTomorrow: byId('log-tomorrow'),
    logSave: byId('log-save'),
    logSaved: byId('log-saved'),
    dueCount: byId('due-count'),
    reviewDue: byId('review-due'),
    reviewAll: byId('review-all'),
    reviewNew: byId('review-new'),
    reviewSearch: byId('review-search'),
    reviewFilterSubject: byId('review-filter-subject'),
    reviewFilterType: byId('review-filter-type'),
    reviewAllList: byId('review-all-list'),
    reviewFormTitle: byId('review-form-title'),
    reviewForm: byId('review-form'),
    rfTitle: byId('rf-title'),
    rfSubject: byId('rf-subject'),
    rfType: byId('rf-type'),
    rfChapter: byId('rf-chapter'),
    rfSource: byId('rf-source'),
    rfError: byId('rf-error'),
    rfLink: byId('rf-link'),
    rfAnswer: byId('rf-answer'),
    rfSubmit: byId('rf-submit'),
    rfCancel: byId('rf-cancel'),
    aiPasteInput: byId('ai-paste-input'),
    aiParseBtn: byId('ai-parse-btn'),
    aiReadClipboard: byId('ai-read-clipboard'),
    aiClearPaste: byId('ai-clear-paste'),
    aiParseFeedback: byId('ai-parse-feedback'),
    aiNoteBox: byId('ai-note-box'),
    aiNoteLocation: byId('ai-note-location'),
    aiNoteOutput: byId('ai-note-output'),
    aiCopyNote: byId('ai-copy-note'),
    statCards: byId('stat-cards'),
    stat14dTotal: byId('stat-14d-total'),
    chartDaily: byId('chart-daily'),
    chartSubjects: byId('chart-subjects'),
    chartErrors: byId('chart-errors'),
    heatmap: byId('heatmap'),
    heatmapNote: byId('heatmap-note'),
    setExam: byId('set-exam'),
    setGoal: byId('set-goal'),
    setSave: byId('set-save'),
    exportBtn: byId('export-btn'),
    importFile: byId('import-file'),
    dataSummary: byId('data-summary'),
    toast: byId('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
  }

  /* ---------------- shared queries ---------------- */

  function pendingTasks() {
    return state.tasks
      .filter((t) => !t.done)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  }

  function dueReviews() {
    const today = todayStr();
    return state.reviews
      .filter((r) => r.due <= today)
      .sort((a, b) => a.due.localeCompare(b.due) || (a.createdAt || 0) - (b.createdAt || 0));
  }

  function computeStreak() {
    const days = new Set(
      state.sessions.filter((s) => Number(s.minutes) > 0).map(sessionDate)
    );
    let cursor = todayStr();
    if (!days.has(cursor)) cursor = addDays(cursor, -1);
    let streak = 0;
    while (days.has(cursor)) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  /* ---------------- render: header ---------------- */

  function renderHeader() {
    const today = todayStr();
    const examDate = state.settings.examDate;
    const days = diffDays(today, examDate);
    const cohort = parseDate(examDate).getFullYear() - 1999;
    let label = '';
    let main = '';
    if (days > 0) {
      label = `距 ${cohort} 届初试`;
      main = `<strong>${days}</strong><em>天</em>`;
    } else if (days === 0) {
      label = `${cohort} 届初试`;
      main = `<strong>今天</strong>`;
    } else {
      label = `${cohort} 届初试已结束`;
      main = `<strong>${-days}</strong><em>天前</em>`;
    }
    els.examCountdown.innerHTML = `<span class="countdown-label">${esc(label)}</span><span class="countdown-main">${main}</span>`;
    els.todayDate.textContent = fullDateCN(new Date());
  }

  /* ---------------- render: today ---------------- */

  function currentElapsedMs() {
    const t = state.activeTimer;
    if (!t) return 0;
    return Math.max(0, (Number(t.elapsedMs) || 0) + (t.startedAt ? Date.now() - t.startedAt : 0));
  }

  function updateTimerDisplay() {
    const t = state.activeTimer;
    const text = t ? fmtElapsed(currentElapsedMs()) : '00:00:00';
    if (els.timerDisplay) els.timerDisplay.textContent = text;
    if (t && t.startedAt) {
      document.title = `${text} · 专注中 · 研途`;
    } else if (document.title !== BASE_TITLE) {
      document.title = BASE_TITLE;
    }
  }

  function renderToday() {
    const today = todayStr();
    const active = state.activeTimer;
    const running = !!(active && active.startedAt);

    // 科目选择
    if (!SUBJECT_MAP[ui.timerSubjectId]) {
      ui.timerSubjectId = active?.subjectId || SUBJECTS[0].id;
    }
    const selSubject = active?.subjectId || ui.timerSubjectId;
    els.timerSubjects.innerHTML = SUBJECTS.map((s) => `
      <button type="button" class="subject-pill ${s.id === selSubject ? 'active' : ''}"
        style="--c:${s.color}" data-subject="${s.id}" ${active ? 'disabled' : ''}>${esc(s.short)}</button>
    `).join('');

    // 任务下拉
    const selectable = pendingTasks();
    if (active?.taskId && !selectable.some((t) => t.id === active.taskId)) {
      const activeTask = state.tasks.find((t) => t.id === active.taskId);
      if (activeTask) selectable.unshift(activeTask);
    }
    const selTask = active ? (active.taskId || '') : (ui.timerTaskId || '');
    els.timerTask.innerHTML = `<option value="">不关联任务</option>` + selectable.map((t) =>
      `<option value="${esc(t.id)}" ${t.id === selTask ? 'selected' : ''}>${esc(t.title)}</option>`
    ).join('');
    els.timerTask.disabled = !!active;

    // 计时状态按钮
    els.timerToggle.textContent = !active ? '开始' : running ? '暂停' : '继续';
    els.timerToggle.className = 'btn primary';
    els.timerStop.className = active ? 'btn' : 'btn hidden';
    els.timerStatus.textContent = !active ? '未开始' : running ? '专注中' : '已暂停';
    els.timerStatus.className = 'pill' + (running ? ' live' : active ? ' paused' : '');
    updateTimerDisplay();

    // 今日任务
    const undone = pendingTasks();
    const doneToday = state.tasks
      .filter((t) => t.done && (t.doneAt ? dateStr(new Date(t.doneAt)) : t.date) === today)
      .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const visibleTasks = [...undone, ...doneToday];
    els.taskCount.textContent = `${doneToday.length} / ${undone.length + doneToday.length}`;
    els.taskList.innerHTML = visibleTasks.length
      ? visibleTasks.map((t) => {
          const sub = subjectOf(t.subjectId);
          const old = !t.done && t.date && t.date < today;
          return `<li class="task-item ${t.done ? 'done' : ''}" data-id="${esc(t.id)}">
            <input type="checkbox" data-act="toggle-task" ${t.done ? 'checked' : ''} aria-label="切换任务完成状态">
            <div class="task-main">
              <p class="task-title">${esc(t.title)}</p>
              <p class="task-meta">
                <span class="subj-dot" style="background:${sub.color}"></span>${esc(sub.short)}
                ${old ? ` · <span class="overdue">${esc(t.date.slice(5))} 未完成</span>` : ''}
              </p>
            </div>
            <button type="button" class="icon-btn" data-act="delete-task" title="删除任务" aria-label="删除任务">×</button>
          </li>`;
        }).join('')
      : '<li class="empty">今天还没有任务，先写下 3 件最重要的事。</li>';

    // 今日概览
    const todayMin = sumMinutes(state.sessions.filter((s) => sessionDate(s) === today));
    const goal = Number(state.settings.dailyGoalMinutes) || DEFAULT_GOAL_MIN;
    const pct = Math.min(100, Math.round((todayMin / goal) * 100));
    const reviewedToday = state.reviews.filter((r) => r.lastReviewed === today).length;
    const dueCount = dueReviews().length;
    els.todayOverview.innerHTML = `
      <div class="mini">
        <span class="mini-label">今日学习</span>
        <strong>${fmtMinutes(todayMin)}</strong>
        <div class="progress"><span style="width:${pct}%"></span></div>
      </div>
      <div class="mini">
        <span class="mini-label">每日目标</span>
        <strong>${fmtMinutes(goal)}</strong>
        <span class="muted small">已完成 ${pct}%</span>
      </div>
      <div class="mini">
        <span class="mini-label">今日已复习</span>
        <strong>${reviewedToday} 条</strong>
      </div>
      <div class="mini">
        <span class="mini-label">待复习</span>
        <strong class="${dueCount > 0 ? 'accent' : ''}">${dueCount} 条</strong>
      </div>
    `;

    // 每日复盘（只在日期变化时覆盖输入框，避免冲掉正在输入的内容）
    els.logDate.textContent = today;
    if (ui.logDate !== today) {
      const log = state.logs[today] || {};
      els.logProblem.value = log.problem || '';
      els.logTomorrow.value = log.tomorrow || '';
      els.logSaved.textContent = '';
      ui.logDate = today;
    }
  }

  /* ---------------- render: review ---------------- */

  function renderReview() {
    const today = todayStr();
    const due = dueReviews();
    els.dueCount.textContent = String(due.length);

    document.querySelectorAll('.seg-btn').forEach((b) => {
      const on = b.dataset.rtab === ui.reviewTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    els.reviewDue.classList.toggle('hidden', ui.reviewTab !== 'due');
    els.reviewAll.classList.toggle('hidden', ui.reviewTab !== 'all');
    els.reviewNew.classList.toggle('hidden', ui.reviewTab !== 'new');

    els.reviewDue.innerHTML = due.length
      ? due.map((r) => {
          const sub = subjectOf(r.subjectId);
          const revealed = ui.revealed.has(r.id);
          const overdueDays = diffDays(r.due, today);
          const dueLabel = overdueDays > 0 ? `逾期 ${overdueDays} 天` : '今日到期';
          const link = safeUrl(r.link);
          const subInfo = [r.chapter, r.source].filter(Boolean).join(' · ');
          const answerBlock = revealed ? `
            <div class="review-answer">${esc(r.answer || '（没有填写要点）')}</div>
            <div class="review-actions">
              <button type="button" class="btn danger-soft" data-act="grade-review" data-grade="again">忘了</button>
              <button type="button" class="btn" data-act="grade-review" data-grade="hard">模糊</button>
              <button type="button" class="btn primary" data-act="grade-review" data-grade="good">记得</button>
              ${link ? `<a class="btn tiny ghost" href="${esc(link)}" ${/^https?:/i.test(link) ? 'target="_blank" rel="noopener"' : ''}>打开笔记 / 来源</a>` : ''}
            </div>` : `
            <div class="review-actions">
              <button type="button" class="btn primary" data-act="reveal-review">显示答案</button>
            </div>`;
          return `<article class="review-card ${revealed ? 'revealed' : ''}" data-id="${esc(r.id)}">
            <div class="review-meta">
              <span class="subj-chip" style="--c:${sub.color}"><i></i>${esc(sub.short)}</span>
              <span class="chip">${esc(r.type)}</span>
              <span class="due-tag ${overdueDays > 0 ? 'overdue' : ''}">${dueLabel} · 已复习 ${r.reviewCount || 0} 次</span>
            </div>
            <h3 class="review-title">${esc(r.title)}</h3>
            ${subInfo || r.errorType ? `<p class="review-sub">${esc([subInfo, r.errorType ? `错因：${r.errorType}` : ''].filter(Boolean).join(' · '))}</p>` : ''}
            ${answerBlock}
          </article>`;
        }).join('')
      : `<div class="card empty-state">
          <h3>今天没有到期的复习</h3>
          <p class="muted">可以先去「新增」录几条错题或知识点，或者回到今日继续学习。</p>
        </div>`;

    renderReviewAllList();
  }

  function renderReviewAllList() {
    const q = (els.reviewSearch.value || '').trim().toLowerCase();
    const fs = els.reviewFilterSubject.value;
    const ft = els.reviewFilterType.value;
    const today = todayStr();

    const list = state.reviews
      .filter((r) => {
        if (fs && r.subjectId !== fs) return false;
        if (ft && r.type !== ft) return false;
        if (!q) return true;
        return [r.title, r.chapter, r.source, r.answer, r.errorType]
          .some((v) => String(v || '').toLowerCase().includes(q));
      })
      .sort((a, b) => a.due.localeCompare(b.due) || (a.createdAt || 0) - (b.createdAt || 0));

    els.reviewAllList.innerHTML = list.length
      ? list.map((r) => {
          const sub = subjectOf(r.subjectId);
          const meta = [r.chapter, r.source, r.errorType ? `错因：${r.errorType}` : '', `已复习 ${r.reviewCount || 0} 次`]
            .filter(Boolean).join(' · ');
          return `<div class="item-row" data-id="${esc(r.id)}">
            <div class="item-main">
              <div class="item-line">
                <span class="subj-chip" style="--c:${sub.color}"><i></i>${esc(sub.short)}</span>
                <span class="chip">${esc(r.type)}</span>
                <span class="due-tag ${r.due <= today ? 'overdue' : ''}">${r.due <= today ? '待复习' : '下次'} ${esc(r.due)}</span>
              </div>
              <p class="item-title">${esc(r.title)}</p>
              <p class="item-sub">${esc(meta)}</p>
            </div>
            <div class="item-actions">
              <button type="button" class="btn tiny" data-act="edit-review">编辑</button>
              <button type="button" class="btn tiny ghost danger-text" data-act="delete-review">删除</button>
            </div>
          </div>`;
        }).join('')
      : `<div class="card empty-state">
          <h3>${state.reviews.length ? '没有符合条件的条目' : '题库还是空的'}</h3>
          <p class="muted">${state.reviews.length ? '换一个关键词或筛选条件试试。' : '切到「新增」，先录入第一条错题或知识点。'}</p>
        </div>`;
  }

  function resetReviewForm(options = {}) {
    els.reviewForm.reset();
    ui.editingReviewId = null;
    els.reviewFormTitle.textContent = '新增复习条目';
    els.rfSubmit.textContent = '保存并加入今日复习';
    els.rfCancel.classList.add('hidden');
    if (options.keepSubject && SUBJECT_MAP[options.keepSubject]) {
      els.rfSubject.value = options.keepSubject;
    }
    if (options.keepType && TYPES.includes(options.keepType)) {
      els.rfType.value = options.keepType;
    }
  }

  function fillReviewForm(r) {
    ui.editingReviewId = r.id;
    els.reviewFormTitle.textContent = '编辑复习条目';
    els.rfSubmit.textContent = '保存修改';
    els.rfCancel.classList.remove('hidden');
    els.rfTitle.value = r.title || '';
    els.rfSubject.value = SUBJECT_MAP[r.subjectId] ? r.subjectId : SUBJECTS[0].id;
    els.rfType.value = r.type || '错题';
    els.rfChapter.value = r.chapter || '';
    els.rfSource.value = r.source || '';
    els.rfError.value = r.errorType || '';
    els.rfLink.value = r.link || '';
    els.rfAnswer.value = r.answer || '';
  }

  /* ---------------- AI paste parsing ---------------- */

  function mapAiSubject(raw) {
    const v = String(raw || '').trim();
    if (!v) return '';
    if (/高数|高等数学/i.test(v)) return 'math-gaoshu';
    if (/线代|线性代数/i.test(v)) return 'math-xiandai';
    if (/数据结构/i.test(v)) return '408-ds';
    if (/计组|计算机组成原理|组成原理/i.test(v)) return '408-co';
    if (/操作系统|(^|[^a-z])os([^a-z]|$)/i.test(v)) return '408-os';
    if (/计网|计算机网络|网络/i.test(v)) return '408-cn';
    if (/英语|english/i.test(v)) return 'english';
    if (/政治|politics/i.test(v)) return 'politics';
    return '';
  }

  function mapAiType(raw) {
    const v = String(raw || '').trim();
    if (!v) return '';
    if (/错题/.test(v)) return '错题';
    if (/知识点|概念|知识/.test(v)) return '知识点';
    if (/公式|定理/.test(v)) return '公式';
    return '';
  }

  function mapAiError(raw) {
    const v = String(raw || '').trim();
    if (!v || /^(不适用|无|没有|—|-|－|n\/?a)$/i.test(v)) return '';
    if (/概念/.test(v)) return '概念不清';
    if (/审题|题意/.test(v)) return '审题失误';
    if (/计算/.test(v)) return '计算错误';
    if (/方法|思路|不会/.test(v)) return '方法不会';
    if (/遗忘|忘记|记错/.test(v)) return '遗忘';
    if (/其他/.test(v)) return '其他';
    return '__unknown__';
  }

  function parseAiFields(text) {
    const fields = {};
    const re = /^(标题|科目|类型|章节|来源|错因|一句话要点|答案要点|要点|笔记链接|链接)\s*[:：]\s*(.*)$/;
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach((line) => {
      let clean = line.trim();
      clean = clean.replace(/^(?:>\s*)+/, '');
      clean = clean.replace(/^(?:[-*+]\s+|\d+[.)、]\s+)+/, '');
      clean = clean.replace(/\*\*|__/g, '').trim();
      const m = clean.match(re);
      if (!m) return;
      const key = AI_FIELD_ALIASES[m[1]];
      const val = m[2].trim();
      if (key && !fields[key]) fields[key] = val;
    });
    return fields;
  }

  function stripAiFrontmatter(md) {
    return String(md || '').replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '').trim();
  }

  function parseAiPaste(text) {
    const warnings = [];
    const raw = String(text || '').replace(/\r\n?/g, '\n').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (!raw) return { error: '请先粘贴 AI 整理的内容' };

    let cardText = raw;
    let noteText = '';
    const noteMarker = raw.search(/【\s*完整笔记\s*】/);
    if (noteMarker >= 0) {
      const tail = raw.slice(noteMarker);
      const marker = tail.match(/^【\s*完整笔记\s*】\s*/);
      cardText = raw.slice(0, noteMarker);
      noteText = tail.slice(marker ? marker[0].length : 0).trim();
    }
    const cardMarker = cardText.search(/【\s*复习卡\s*】/);
    if (cardMarker >= 0) {
      const tail = cardText.slice(cardMarker);
      const marker = tail.match(/^【\s*复习卡\s*】\s*/);
      cardText = tail.slice(marker ? marker[0].length : 0);
    }
    if (!noteText) {
      const lines = cardText.split('\n');
      const idx = lines.findIndex((line) => /^##\s+/.test(line.trim()));
      if (idx > 0) {
        const head = lines.slice(0, idx).join('\n');
        if (/^(?:[-*+>\s]*)(?:标题|科目|类型|一句话要点)\s*[:：]/m.test(head)) {
          noteText = lines.slice(idx).join('\n').trim();
          cardText = head;
        }
      }
    }

    const fields = parseAiFields(cardText);
    if (!Object.keys(fields).length) {
      return { error: '没有识别到【复习卡】字段。请确认 AI 按提示词输出，并复制了完整内容。' };
    }

    let title = (fields.title || '').trim();
    if (!title) {
      const h1 = noteText.match(/^#\s+(.+)$/m);
      if (h1) {
        title = h1[1].trim();
        warnings.push('未识别到标题，已用笔记的一级标题');
      } else {
        warnings.push('未识别到标题，请手动补充');
      }
    }
    title = title.slice(0, 120);

    const subjectRaw = (fields.subject || '').trim();
    const subjectId = mapAiSubject(subjectRaw);
    if (!subjectId) {
      warnings.push(subjectRaw ? `科目“${subjectRaw.slice(0, 30)}”未识别，请手动选择` : '未识别到科目，请手动选择');
    }

    const errorMapped = mapAiError(fields.errorType);
    let type = mapAiType(fields.type);
    if (!type) {
      if (fields.errorType && errorMapped && errorMapped !== '__unknown__') type = '错题';
      else if (/^##\s*我的错误思路/m.test(noteText)) type = '错题';
      else type = '知识点';
      warnings.push(fields.type
        ? `类型“${fields.type.slice(0, 20)}”未识别，暂按“${type}”处理`
        : `未识别到类型，暂按“${type}”处理`);
    }

    let errorType = '';
    if (type === '错题' && fields.errorType) {
      if (errorMapped === '__unknown__') warnings.push(`错因“${fields.errorType.slice(0, 20)}”未识别，请手动选择`);
      else errorType = errorMapped || '';
    }

    let answer = (fields.answer || '').trim();
    if (!answer) warnings.push('未识别到一句话要点，请手动补充');
    answer = answer.slice(0, 5000);

    let link = '';
    if (fields.link) {
      link = safeUrl(fields.link);
      if (!link) warnings.push('笔记链接格式不支持，已忽略');
    }

    const fullNote = stripAiFrontmatter(noteText);
    if (!fullNote) warnings.push('未检测到【完整笔记】部分，未生成可复制的 Obsidian 笔记');

    return {
      title,
      subjectId,
      subjectRaw,
      type,
      chapter: (fields.chapter || '').trim().slice(0, 60),
      source: (fields.source || '').trim().slice(0, 80),
      errorType,
      answer,
      link,
      fullNote,
      warnings
    };
  }

  function yamlQuoted(v) {
    return `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
  }

  function suggestNoteFolder(subjectId, type) {
    if (!subjectId) return '';
    if (type === '错题') {
      if (subjectId === 'math-gaoshu' || subjectId === 'math-xiandai') return '05-错题/数学二';
      if (subjectId.startsWith('408-')) return '05-错题/408';
      if (subjectId === 'english') return '05-错题/英语';
      if (subjectId === 'politics') return '05-错题/政治';
      return '';
    }
    if (subjectId === 'math-gaoshu') return type === '公式' ? '01-数学二/公式卡' : '01-数学二/高数';
    if (subjectId === 'math-xiandai') return type === '公式' ? '01-数学二/公式卡' : '01-数学二/线代';
    if (subjectId === '408-ds') return '02-408/数据结构';
    if (subjectId === '408-co') return '02-408/计算机组成原理';
    if (subjectId === '408-os') return '02-408/操作系统';
    if (subjectId === '408-cn') return '02-408/计算机网络';
    if (subjectId === 'english') return '03-英语';
    if (subjectId === 'politics') return '04-政治';
    return '';
  }

  function suggestNoteFileName(title) {
    const clean = String(title || '')
      .replace(/[\\/:*?"<>|#^\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '')
      .slice(0, 60);
    return clean || '未命名笔记';
  }

  function buildObsidianNote(parsed) {
    const sub = SUBJECT_MAP[parsed.subjectId];
    const subjectDisplay = sub ? sub.name : (parsed.subjectRaw || '待补充');
    const lines = ['---'];
    if (parsed.type === '错题') {
      lines.push('type: mistake');
      lines.push(`subject: ${yamlQuoted(subjectDisplay)}`);
      lines.push(`chapter: ${yamlQuoted(parsed.chapter)}`);
      lines.push(`topic: ${yamlQuoted(parsed.title || '未命名笔记')}`);
      if (parsed.source) lines.push(`source: ${yamlQuoted(parsed.source)}`);
      if (parsed.errorType) lines.push(`errorType: ${yamlQuoted(parsed.errorType)}`);
      lines.push('status: 未掌握');
    } else {
      lines.push('type: concept');
      lines.push(`subject: ${yamlQuoted(subjectDisplay)}`);
      lines.push(`chapter: ${yamlQuoted(parsed.chapter)}`);
      if (parsed.source) lines.push(`source: ${yamlQuoted(parsed.source)}`);
      lines.push('status: 学习中');
    }
    lines.push(`created: ${todayStr()}`);
    lines.push('---');
    lines.push('');
    lines.push(`# ${parsed.title || '未命名笔记'}`);
    lines.push('');

    let body = String(parsed.fullNote || '').replace(/^\s*#\s+[^\n]+\n+/, '').trim();
    if (!body && parsed.answer) body = `## 一句话要点\n\n${parsed.answer}`;
    if (body) lines.push(body);
    return `${lines.join('\n').trim()}\n`;
  }

  function applyAiParsedToForm(parsed) {
    els.rfTitle.value = parsed.title || '';
    if (parsed.subjectId && SUBJECT_MAP[parsed.subjectId]) els.rfSubject.value = parsed.subjectId;
    if (TYPES.includes(parsed.type)) els.rfType.value = parsed.type;
    els.rfChapter.value = parsed.chapter || '';
    els.rfSource.value = parsed.source || '';
    els.rfError.value = parsed.errorType || '';
    els.rfLink.value = parsed.link || '';
    els.rfAnswer.value = parsed.answer || '';
  }

  function parseAndFillAi() {
    const parsed = parseAiPaste(els.aiPasteInput.value || '');
    if (parsed.error) {
      ui.aiFullNote = '';
      els.aiParseFeedback.textContent = parsed.error;
      els.aiParseFeedback.classList.add('warn');
      els.aiNoteBox.classList.add('hidden');
      els.aiNoteOutput.value = '';
      els.aiNoteLocation.textContent = '';
      return;
    }
    applyAiParsedToForm(parsed);
    ui.aiFullNote = parsed.fullNote || '';
    if (parsed.fullNote) {
      els.aiNoteOutput.value = buildObsidianNote(parsed);
      const folder = suggestNoteFolder(parsed.subjectId, parsed.type);
      const name = suggestNoteFileName(parsed.title);
      els.aiNoteLocation.textContent = folder
        ? `建议保存到：${folder}/${name}.md`
        : '科目未识别：请先在表单里选好科目，再决定保存到哪个目录。';
      els.aiNoteBox.classList.remove('hidden');
    } else {
      els.aiNoteOutput.value = '';
      els.aiNoteLocation.textContent = '';
      els.aiNoteBox.classList.add('hidden');
    }
    if (parsed.warnings.length) {
      els.aiParseFeedback.textContent = `已填入表单，请检查：${parsed.warnings.join('；')}`;
      els.aiParseFeedback.classList.add('warn');
    } else {
      els.aiParseFeedback.textContent = '已填入表单，请检查后保存。';
      els.aiParseFeedback.classList.remove('warn');
    }
  }

  function refreshAiNoteFromForm() {
    if (!ui.aiFullNote) return;
    const subjectId = els.rfSubject.value;
    const type = TYPES.includes(els.rfType.value) ? els.rfType.value : '错题';
    const parsed = {
      title: els.rfTitle.value.trim(),
      subjectId,
      subjectRaw: SUBJECT_MAP[subjectId] ? SUBJECT_MAP[subjectId].name : '',
      type,
      chapter: els.rfChapter.value.trim(),
      source: els.rfSource.value.trim(),
      errorType: type === '错题' ? (els.rfError.value || '') : '',
      answer: els.rfAnswer.value.trim(),
      fullNote: ui.aiFullNote
    };
    els.aiNoteOutput.value = buildObsidianNote(parsed);
    const folder = suggestNoteFolder(subjectId, type);
    els.aiNoteLocation.textContent = folder
      ? `建议保存到：${folder}/${suggestNoteFileName(parsed.title)}.md`
      : '科目未识别：请先在表单里选好科目，再决定保存到哪个目录。';
    els.aiNoteBox.classList.remove('hidden');
  }

  function clearAiPaste() {
    ui.aiFullNote = '';
    els.aiPasteInput.value = '';
    els.aiParseFeedback.textContent = '';
    els.aiParseFeedback.classList.remove('warn');
    els.aiNoteBox.classList.add('hidden');
    els.aiNoteOutput.value = '';
    els.aiNoteLocation.textContent = '';
  }

  async function copyTextToClipboard(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) {
      console.warn('Clipboard API 复制失败，尝试回退', err);
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) {
      console.warn('复制失败', err);
      return false;
    }
  }

  async function readClipboardAndParse() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      els.aiParseFeedback.textContent = '当前浏览器不支持读取剪贴板，请手动粘贴到文本框。';
      els.aiParseFeedback.classList.add('warn');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        els.aiParseFeedback.textContent = '剪贴板是空的。';
        els.aiParseFeedback.classList.add('warn');
        return;
      }
      els.aiPasteInput.value = text;
      parseAndFillAi();
    } catch (err) {
      console.warn('读取剪贴板失败', err);
      els.aiParseFeedback.textContent = '没有拿到剪贴板权限，请手动长按粘贴到文本框。';
      els.aiParseFeedback.classList.add('warn');
    }
  }

  function selectReviewTab(tab) {
    if (tab === 'new') {
      if (ui.editingReviewId) resetReviewForm();
    } else if (ui.editingReviewId) {
      resetReviewForm();
    }
    ui.reviewTab = tab;
    renderReview();
  }

  function gradeReview(id, grade) {
    const r = state.reviews.find((x) => x.id === id);
    if (!r) return;
    const today = todayStr();
    if (grade === 'good') {
      const nextStage = Math.min((Number(r.stage) || 0) + 1, INTERVALS.length - 1);
      r.stage = nextStage;
      r.due = addDays(today, INTERVALS[nextStage]);
    } else if (grade === 'hard') {
      r.due = addDays(today, 1);
    } else {
      r.stage = 0;
      r.due = addDays(today, 1);
    }
    r.lastReviewed = today;
    r.reviewCount = (Number(r.reviewCount) || 0) + 1;
    r.lastGrade = grade;
    r.updatedAt = Date.now();
    ui.revealed.delete(id);
    saveState();
    showToast(`已安排下次复习：${r.due}`);
    renderAll();
  }

  /* ---------------- render: stats ---------------- */

  function renderStats() {
    const today = todayStr();
    const sessions = state.sessions.filter((s) => Number(s.minutes) > 0);
    const todayMin = sumMinutes(sessions.filter((s) => sessionDate(s) === today));
    const monthMin = sumMinutes(sessions.filter((s) => sessionDate(s).slice(0, 7) === today.slice(0, 7)));
    const totalMin = sumMinutes(sessions);
    const streak = computeStreak();
    const dueCount = dueReviews().length;

    const cards = [
      ['今日学习', fmtMinutes(todayMin), false],
      ['累计学习', fmtMinutes(totalMin), false],
      ['本月学习', fmtMinutes(monthMin), false],
      ['连续学习', `${streak} 天`, true],
      ['待复习', `${dueCount} 条`, dueCount > 0],
      ['复习条目', `${state.reviews.length} 条`, false]
    ];
    els.statCards.innerHTML = cards.map(([label, value, accent]) => `
      <div class="stat-card ${accent ? 'accent' : ''}">
        <span class="label">${label}</span><strong>${value}</strong>
      </div>`).join('');

    // 近 14 天柱状图
    const dayList = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = addDays(today, -i);
      dayList.push({ date: d, minutes: sumMinutes(sessions.filter((s) => sessionDate(s) === d)) });
    }
    const maxDay = Math.max(60, ...dayList.map((d) => d.minutes));
    els.stat14dTotal.textContent = fmtMinutes(sumMinutes(dayList));
    els.chartDaily.innerHTML = dayList.map((d, i) => {
      const pct = d.minutes > 0 ? Math.max(3, Math.round((d.minutes / maxDay) * 100)) : 0;
      const showLabel = i % 2 === 0 || i === 13;
      return `<div class="bar-col" title="${d.date} · ${fmtMinutes(d.minutes)}">
        <div class="bar-track"><div class="bar-fill ${d.minutes > 0 ? '' : 'zero'}" style="height:${pct}%"></div></div>
        <span class="bar-label">${showLabel ? d.date.slice(8) : ''}</span>
      </div>`;
    }).join('');

    // 近 7 天各科时长
    const weekStart = addDays(today, -6);
    const weekSessions = sessions.filter((s) => {
      const d = sessionDate(s);
      return d >= weekStart && d <= today;
    });
    const bySubject = new Map();
    weekSessions.forEach((s) => {
      const key = SUBJECT_MAP[s.subjectId] ? s.subjectId : '__other';
      bySubject.set(key, (bySubject.get(key) || 0) + (Number(s.minutes) || 0));
    });
    const subjectItems = [...bySubject.entries()]
      .map(([id, minutes]) => {
        const sub = SUBJECT_MAP[id] || FALLBACK_SUBJECT;
        return { name: sub.name, color: sub.color, minutes };
      })
      .filter((x) => x.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes);
    const maxSub = Math.max(1, ...subjectItems.map((x) => x.minutes));
    els.chartSubjects.innerHTML = subjectItems.length
      ? subjectItems.map((x) => `
          <div class="hbar">
            <div class="hbar-top"><span><i class="hbar-dot" style="background:${x.color}"></i>${esc(x.name)}</span><span>${fmtMinutes(x.minutes)}</span></div>
            <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round((x.minutes / maxSub) * 100)}%;background:${x.color}"></div></div>
          </div>`).join('')
      : '<p class="empty">近 7 天还没有学习记录。</p>';

    // 错因分布
    const errorCounts = new Map();
    state.reviews.forEach((r) => {
      if (r.errorType) errorCounts.set(r.errorType, (errorCounts.get(r.errorType) || 0) + 1);
    });
    const errorItems = [...errorCounts.entries()].sort((a, b) => b[1] - a[1]);
    const maxErr = Math.max(1, ...errorItems.map((x) => x[1]));
    els.chartErrors.innerHTML = errorItems.length
      ? errorItems.map(([name, count]) => `
          <div class="hbar">
            <div class="hbar-top"><span>${esc(name)}</span><span>${count} 条</span></div>
            <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round((count / maxErr) * 100)}%;background:#f97316"></div></div>
          </div>`).join('')
      : '<p class="empty">还没有填写过错因的条目。</p>';

    // 近 12 周热力图（一周一列，周一到周日）
    const todayD = parseDate(today);
    const dow = (todayD.getDay() + 6) % 7;
    const thisMonday = addDays(today, -dow);
    const startMonday = addDays(thisMonday, -7 * 11);
    const minutesByDay = new Map();
    sessions.forEach((s) => {
      const d = sessionDate(s);
      minutesByDay.set(d, (minutesByDay.get(d) || 0) + (Number(s.minutes) || 0));
    });
    const cells = [];
    for (let w = 0; w < 12; w += 1) {
      for (let day = 0; day < 7; day += 1) {
        const d = addDays(startMonday, w * 7 + day);
        const future = d > today;
        const minutes = minutesByDay.get(d) || 0;
        let level = 0;
        if (!future && minutes > 0) {
          if (minutes >= 300) level = 4;
          else if (minutes >= 180) level = 3;
          else if (minutes >= 60) level = 2;
          else level = 1;
        }
        cells.push(`<span class="heat-cell ${future ? 'future' : `l${level}`}" title="${d}${future ? '' : ` · ${fmtMinutes(minutes)}`}"></span>`);
      }
    }
    els.heatmap.innerHTML = cells.join('');
    els.heatmapNote.textContent = `统计范围 ${startMonday} ~ ${today} · 颜色越深，当天学习时间越长。`;
  }

  /* ---------------- render: settings ---------------- */

  function renderSettings() {
    if (document.activeElement !== els.setExam) els.setExam.value = state.settings.examDate;
    if (document.activeElement !== els.setGoal) els.setGoal.value = state.settings.dailyGoalMinutes;
    const last = state.updatedAt ? new Date(state.updatedAt) : null;
    const lastText = last ? ` · 最近保存 ${last.getMonth() + 1}/${last.getDate()} ${pad2(last.getHours())}:${pad2(last.getMinutes())}` : '';
    els.dataSummary.textContent = `${state.sessions.length} 条学习记录 · ${state.reviews.length} 条复习条目 · ${state.tasks.length} 条任务 · ${Object.keys(state.logs).length} 天复盘${lastText}`;
    els.manualDate.max = todayStr();
  }

  function renderAll() {
    renderHeader();
    renderToday();
    renderReview();
    renderStats();
    renderSettings();
  }

  /* ---------------- actions ---------------- */

  function startTimer() {
    const subjectId = (state.activeTimer?.subjectId) || ui.timerSubjectId || SUBJECTS[0].id;
    if (!SUBJECT_MAP[subjectId]) return;
    state.activeTimer = {
      subjectId,
      taskId: (clsTaskSelection() || ''),
      startedAt: Date.now(),
      elapsedMs: 0
    };
    saveState();
    renderAll();
  }

  function clsTaskSelection() {
    return els.timerTask ? els.timerTask.value : '';
  }

  function toggleTimer() {
    const t = state.activeTimer;
    if (!t) {
      startTimer();
      return;
    }
    if (t.startedAt) {
      t.elapsedMs = (Number(t.elapsedMs) || 0) + (Date.now() - t.startedAt);
      t.startedAt = null;
      saveState();
      renderAll();
    } else {
      t.startedAt = Date.now();
      saveState();
      renderAll();
    }
  }

  function stopTimer() {
    const t = state.activeTimer;
    if (!t) return;
    const elapsed = currentElapsedMs();
    if (elapsed < 60000) {
      state.activeTimer = null;
      saveState();
      showToast('不足 1 分钟，本次计时已取消');
      renderAll();
      return;
    }
    const minutes = Math.max(1, Math.round(elapsed / 60000));
    const now = Date.now();
    const sub = subjectOf(t.subjectId);
    state.sessions.push({
      id: uid(),
      subjectId: t.subjectId,
      date: todayStr(),
      minutes,
      taskId: t.taskId || '',
      note: '',
      manual: false,
      createdAt: now,
      startedAt: Math.round(now - elapsed),
      endedAt: now
    });
    state.activeTimer = null;
    saveState();
    showToast(`已记录：${sub.short} ${fmtMinutes(minutes)}`);
    renderAll();
  }

  function addTask(title, subjectId) {
    state.tasks.push({
      id: uid(),
      title,
      subjectId: SUBJECT_MAP[subjectId] ? subjectId : SUBJECTS[0].id,
      date: todayStr(),
      done: false,
      doneAt: null,
      createdAt: Date.now()
    });
    saveState();
    renderAll();
  }

  function editReview(id) {
    const r = state.reviews.find((x) => x.id === id);
    if (!r) return;
    ui.reviewTab = 'new';
    clearAiPaste();
    fillReviewForm(r);
    renderReview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function deleteReview(id) {
    const r = state.reviews.find((x) => x.id === id);
    if (!r) return;
    if (!window.confirm(`确定删除「${r.title}」吗？删除后无法恢复。`)) return;
    state.reviews = state.reviews.filter((x) => x.id !== id);
    ui.revealed.delete(id);
    if (ui.editingReviewId === id) resetReviewForm();
    saveState();
    showToast('条目已删除');
    renderAll();
  }

  function exportData() {
    const payload = {
      app: 'yantu',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      state: { ...state, activeTimer: null }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yantu-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveState();
    renderSettings();
    showToast('已导出备份文件');
  }

  async function importData(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawState = parsed && parsed.app === 'yantu' ? parsed.state : parsed;
      if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
        throw new Error('不是有效的备份文件');
      }
      if (!Array.isArray(rawState.sessions) && !Array.isArray(rawState.reviews) && !Array.isArray(rawState.tasks)) {
        throw new Error('文件里没有学习数据');
      }
      if (!window.confirm('导入会覆盖当前全部本机数据，确定继续吗？')) return;

      const imported = normalizeState(rawState);
      imported.activeTimer = null;
      state = imported;
      ui.revealed.clear();
      ui.editingReviewId = null;
      ui.reviewTab = 'due';
      ui.logDate = null;
      ui.timerSubjectId = state.sessions.length
        ? state.sessions[state.sessions.length - 1].subjectId
        : SUBJECTS[0].id;
      ui.timerTaskId = '';
      ui.lastDay = todayStr();
      clearAiPaste();
      resetReviewForm();
      saveState();
      renderAll();
      showToast('导入成功');
    } catch (err) {
      console.error(err);
      showToast(`导入失败：${err.message || '文件无法读取'}`);
    }
  }

  /* ---------------- events ---------------- */

  function populateSelects() {
    SUBJECTS.forEach((s) => {
      [els.manualSubject, els.taskSubject, els.rfSubject].forEach((sel) => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        sel.appendChild(opt);
      });
      const filterOpt = document.createElement('option');
      filterOpt.value = s.id;
      filterOpt.textContent = s.name;
      els.reviewFilterSubject.appendChild(filterOpt);
    });
    els.reviewFilterType.innerHTML = '<option value="">全部类型</option>' + TYPES.map((t) => `<option value="${t}">${t}</option>`).join('');
  }

  function showView(view) {
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${view}`);
    });
    document.querySelectorAll('.tabbar .tab').forEach((t) => {
      const on = t.dataset.view === view;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function bindEvents() {
    document.querySelectorAll('.tabbar .tab').forEach((t) => {
      t.addEventListener('click', () => showView(t.dataset.view));
    });

    els.timerSubjects.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-subject]');
      if (!btn || state.activeTimer) return;
      ui.timerSubjectId = btn.dataset.subject;
      renderToday();
    });

    els.timerTask.addEventListener('change', () => {
      if (!state.activeTimer) ui.timerTaskId = els.timerTask.value;
    });

    els.timerToggle.addEventListener('click', toggleTimer);
    els.timerStop.addEventListener('click', stopTimer);

    els.manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const subjectId = els.manualSubject.value;
      const minutes = Math.round(Number(els.manualMinutes.value));
      const date = els.manualDate.value;
      const note = els.manualNote.value.trim();
      if (!SUBJECT_MAP[subjectId]) return;
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
        showToast('补录时长请填 1–1440 分钟');
        return;
      }
      if (!isValidDate(date) || date > todayStr()) {
        showToast('补录日期不能晚于今天');
        return;
      }
      state.sessions.push({
        id: uid(),
        subjectId,
        date,
        minutes,
        taskId: '',
        note,
        manual: true,
        createdAt: Date.now(),
        startedAt: null,
        endedAt: null
      });
      saveState();
      els.manualMinutes.value = '';
      els.manualNote.value = '';
      showToast(`已补录：${subjectOf(subjectId).short} ${fmtMinutes(minutes)}`);
      renderAll();
    });

    els.taskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = els.taskInput.value.trim();
      if (!title) return;
      addTask(title, els.taskSubject.value);
      els.taskInput.value = '';
      els.taskInput.focus();
    });

    els.taskList.addEventListener('change', (e) => {
      if (!e.target.matches('input[data-act="toggle-task"]')) return;
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      const task = state.tasks.find((t) => t.id === li.dataset.id);
      if (!task) return;
      task.done = e.target.checked;
      task.doneAt = task.done ? Date.now() : null;
      if (task.done && ui.timerTaskId === task.id) ui.timerTaskId = '';
      saveState();
      renderAll();
    });

    els.taskList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act="delete-task"]');
      if (!btn) return;
      const li = btn.closest('li[data-id]');
      if (!li) return;
      if (!window.confirm('删除这条任务？')) return;
      state.tasks = state.tasks.filter((t) => t.id !== li.dataset.id);
      if (ui.timerTaskId === li.dataset.id) ui.timerTaskId = '';
      if (state.activeTimer && state.activeTimer.taskId === li.dataset.id) state.activeTimer.taskId = '';
      saveState();
      renderAll();
    });

    els.logSave.addEventListener('click', () => {
      const today = todayStr();
      const log = {
        problem: els.logProblem.value.trim(),
        tomorrow: els.logTomorrow.value.trim(),
        updatedAt: Date.now()
      };
      state.logs[today] = log;
      saveState();
      const d = new Date();
      els.logSaved.textContent = `已保存 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
      showToast('复盘已保存');
    });

    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => selectReviewTab(b.dataset.rtab));
    });

    els.reviewDue.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const card = btn.closest('[data-id]');
      if (!card) return;
      const id = card.dataset.id;
      if (btn.dataset.act === 'reveal-review') {
        ui.revealed.add(id);
        renderReview();
      } else if (btn.dataset.act === 'grade-review') {
        gradeReview(id, btn.dataset.grade);
      }
    });

    els.reviewAllList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const row = btn.closest('[data-id]');
      if (!row) return;
      if (btn.dataset.act === 'edit-review') editReview(row.dataset.id);
      else if (btn.dataset.act === 'delete-review') deleteReview(row.dataset.id);
    });

    els.reviewSearch.addEventListener('input', renderReviewAllList);
    els.reviewFilterSubject.addEventListener('change', renderReviewAllList);
    els.reviewFilterType.addEventListener('change', renderReviewAllList);

    els.reviewForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {
        title: els.rfTitle.value.trim(),
        subjectId: SUBJECT_MAP[els.rfSubject.value] ? els.rfSubject.value : SUBJECTS[0].id,
        type: TYPES.includes(els.rfType.value) ? els.rfType.value : '错题',
        chapter: els.rfChapter.value.trim(),
        source: els.rfSource.value.trim(),
        errorType: els.rfError.value,
        link: els.rfLink.value.trim(),
        answer: els.rfAnswer.value.trim()
      };
      if (!data.title || !data.answer) {
        showToast('请填写标题和一句话要点');
        return;
      }
      const now = Date.now();
      if (ui.editingReviewId) {
        const r = state.reviews.find((x) => x.id === ui.editingReviewId);
        if (r) Object.assign(r, data, { updatedAt: now });
        resetReviewForm();
        ui.reviewTab = 'all';
        saveState();
        showToast('已保存修改');
        renderAll();
        return;
      }
      state.reviews.push({
        id: uid(),
        ...data,
        stage: 0,
        due: todayStr(),
        lastReviewed: null,
        reviewCount: 0,
        lastGrade: null,
        createdAt: now,
        updatedAt: now
      });
      saveState();
      resetReviewForm({ keepSubject: data.subjectId, keepType: data.type });
      ui.aiFullNote = '';
      if (!els.aiNoteBox.classList.contains('hidden')) {
        els.aiParseFeedback.textContent = '复习卡已保存；上方完整笔记仍可复制到 Obsidian。';
        els.aiParseFeedback.classList.remove('warn');
      }
      showToast('已保存，并加入今日复习');
      renderAll();
      els.rfTitle.focus();
    });

    els.rfCancel.addEventListener('click', () => {
      resetReviewForm();
      ui.reviewTab = 'all';
      renderReview();
    });

    ['input', 'change'].forEach((evt) => {
      els.reviewForm.addEventListener(evt, refreshAiNoteFromForm);
    });

    els.aiParseBtn.addEventListener('click', parseAndFillAi);
    els.aiReadClipboard.addEventListener('click', readClipboardAndParse);
    els.aiClearPaste.addEventListener('click', clearAiPaste);
    els.aiCopyNote.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(els.aiNoteOutput.value);
      showToast(ok ? '已复制完整笔记，可粘贴到 Obsidian' : '复制失败，请长按笔记框手动复制');
    });

    els.setSave.addEventListener('click', () => {
      const examDate = els.setExam.value;
      if (!isValidDate(examDate)) {
        showToast('请选择有效的初试日期');
        return;
      }
      const goal = Number(els.setGoal.value);
      if (!Number.isFinite(goal) || goal < 30 || goal > 1440) {
        showToast('每日目标请填 30–1440 分钟');
        return;
      }
      state.settings.examDate = examDate;
      state.settings.dailyGoalMinutes = Math.round(goal);
      saveState();
      renderAll();
      showToast('设置已保存');
    });

    els.exportBtn.addEventListener('click', exportData);

    els.importFile.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      await importData(file);
    });
  }

  /* ---------------- tick & init ---------------- */

  function tick() {
    updateTimerDisplay();
    const today = todayStr();
    if (today !== ui.lastDay) {
      ui.lastDay = today;
      ui.logDate = null;
      renderAll();
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker 注册失败：', err);
    });
  }

  function init() {
    populateSelects();
    els.manualDate.value = todayStr();
    els.manualDate.max = todayStr();
    ui.timerSubjectId = state.activeTimer?.subjectId ||
      state.sessions[state.sessions.length - 1]?.subjectId ||
      SUBJECTS[0].id;
    if (!SUBJECT_MAP[ui.timerSubjectId]) ui.timerSubjectId = SUBJECTS[0].id;
    bindEvents();
    renderAll();
    tick();
    setInterval(tick, 1000);
    registerServiceWorker();
  }

  init();
})();
