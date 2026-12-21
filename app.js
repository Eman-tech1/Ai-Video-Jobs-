/* ══════════════════════════════════════
   AI Video Jobs — Frontend Logic
   ══════════════════════════════════════ */

const API_BASE = '/api'; // relative URL — works on any device
const BOOKMARK_KEY = 'ai_video_jobs_bookmarks';

// ─── State ──────────────────────────────────
let state = {
  allJobs: [],
  filteredJobs: [],
  displayedCount: 0,
  batchSize: 12,
  typeFilter: 'all',
  platformFilter: 'all',
  sortBy: 'newest',
  searchQuery: 'AI video creation',
  bookmarks: new Set(),
  showingBookmarks: false,
  notificationsEnabled: false,
  autoRefreshEnabled: false,
  autoRefreshSeconds: 3600,
  autoRefreshTimer: null,
  previousJobIds: new Set(),
};

// ─── DOM Refs ────────────────────────────────
const $searchInput = document.getElementById('search-input');
const $btnSearch = document.getElementById('btn-search');
const $jobsGrid = document.getElementById('jobs-grid');
const $loadingState = document.getElementById('loading-state');
const $errorState = document.getElementById('error-state');
const $emptyState = document.getElementById('empty-state');
const $errorMessage = document.getElementById('error-message');
const $resultsInfo = document.getElementById('results-info');
const $statusBadge = document.getElementById('status-badge');
const $statusLabel = $statusBadge.querySelector('.status-label');
const $bookmarkCount = document.getElementById('bookmark-count');
const $loadMoreWrap = document.getElementById('load-more-wrap');
const $btnLoadMore = document.getElementById('btn-load-more');
const $btnBookmarks = document.getElementById('btn-bookmarks');
const $bookmarksPanel = document.getElementById('bookmarks-panel');
const $bookmarksGrid = document.getElementById('bookmarks-grid');
const $btnCloseBookmarks = document.getElementById('btn-close-bookmarks');
const $btnRefresh = document.getElementById('btn-refresh');
const $btnRetry = document.getElementById('btn-retry');
const $btnNotify = document.getElementById('btn-notify');
const $notifyLabel = document.getElementById('notify-label');
const $btnExport = document.getElementById('btn-export');
const $btnAutoRefresh = document.getElementById('btn-auto-refresh');
const $autoRefreshLabel = document.getElementById('auto-refresh-label');
const $autoRefreshCountdown = document.getElementById('auto-refresh-countdown');
const $toastContainer = document.getElementById('toast-container');
const $typeChips = document.querySelectorAll('#type-chips .chip');
const $sortSelect = document.getElementById('sort-select');
const $platformSelect = document.getElementById('platform-select');
const template = document.getElementById('job-card-template');

// ─── Bookmarks ───────────────────────────────
function loadBookmarks() {
  try {
    const saved = localStorage.getItem(BOOKMARK_KEY);
    if (saved) state.bookmarks = new Set(JSON.parse(saved));
  } catch {}
  updateBookmarkCount();
}

function saveBookmarks() {
  localStorage.setItem(BOOKMARK_KEY, JSON.stringify([...state.bookmarks]));
  updateBookmarkCount();
}

function toggleBookmark(jobId, cardEl) {
  if (state.bookmarks.has(jobId)) {
    state.bookmarks.delete(jobId);
    cardEl.querySelector('.btn-bookmark')?.classList.remove('active');
  } else {
    state.bookmarks.add(jobId);
    cardEl.querySelector('.btn-bookmark')?.classList.add('active');
  }
  saveBookmarks();
  // Update all cards with same jobId (safe against special characters in IDs)
  document.querySelectorAll('.job-card').forEach(card => {
    if (card.dataset.jobId !== jobId) return;
    const btn = card.querySelector('.btn-bookmark');
    if (!btn) return;
    if (state.bookmarks.has(jobId)) btn.classList.add('active');
    else btn.classList.remove('active');
  });
}

function updateBookmarkCount() {
  const count = state.bookmarks.size;
  if (count > 0) {
    $bookmarkCount.textContent = count;
    $bookmarkCount.classList.remove('hidden');
  } else {
    $bookmarkCount.classList.add('hidden');
  }
}

// ─── Toast Notifications ───────────────────────────
function showToast(icon, title, message, duration = 5000) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      <div class="toast-message">${message}</div>
    </div>
    <button class="toast-close" aria-label="Close">&times;</button>
  `;
  $toastContainer.appendChild(toast);
  toast.querySelector('.toast-close').addEventListener('click', () => dismissToast(toast));
  if (duration > 0) setTimeout(() => dismissToast(toast), duration);
}

function dismissToast(toast) {
  toast.classList.add('toast-out');
  setTimeout(() => toast.remove(), 350);
}

// ─── Browser Notifications ───────────────────────
async function toggleNotifications() {
  if (state.notificationsEnabled) {
    state.notificationsEnabled = false;
    $btnNotify.classList.remove('active');
    $notifyLabel.textContent = 'Alerts';
    showToast('🔕', 'Alerts Off', 'You will no longer receive job alerts.');
    return;
  }
  if (!('Notification' in window)) {
    showToast('⚠️', 'Not Supported', 'Browser notifications are not supported in this browser.');
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === 'granted') {
    state.notificationsEnabled = true;
    $btnNotify.classList.add('active');
    $notifyLabel.textContent = 'Alerts On';
    showToast('🔔', 'Alerts Enabled', 'You will be notified when new AI video jobs are found.');
  } else {
    showToast('🚫', 'Permission Denied', 'Please allow notifications in your browser settings and try again.');
  }
}

async function sendBrowserNotification(newCount) {
  if (!state.notificationsEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
  const title = '🎬 New AI Video Jobs Found!';
  const options = {
    body: `${newCount} new job${newCount > 1 ? 's' : ''} just appeared. Tap to view them.`,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'ai-video-jobs',
  };
  try {
    // Service worker notifications are required on mobile browsers (e.g. Android Chrome)
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
    new Notification(title, options);
  } catch (err) {
    console.warn('Browser notification skipped:', err.message);
  }
}

// ─── Auto-Refresh ──────────────────────────────
function formatCountdown(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `↻ ${m}:${s}`;
}

function startAutoRefresh() {
  state.autoRefreshEnabled = true;
  state.autoRefreshSeconds = 3600;
  $btnAutoRefresh.classList.add('active');
  $autoRefreshLabel.textContent = 'On';
  $autoRefreshCountdown.classList.remove('hidden');
  $autoRefreshCountdown.textContent = formatCountdown(state.autoRefreshSeconds);
  showToast('🔁', 'Auto-Refresh On', 'Jobs will automatically refresh every 60 minutes.');

  // Countdown tick every second
  state.autoRefreshTimer = setInterval(() => {
    state.autoRefreshSeconds--;
    $autoRefreshCountdown.textContent = formatCountdown(state.autoRefreshSeconds);
    if (state.autoRefreshSeconds <= 0) {
      state.autoRefreshSeconds = 3600;
      fetchJobs(true).then(() => {
        showToast('🔄', 'Auto-Refreshed', 'Job listings have been updated with the latest opportunities.');
      });
    }
  }, 1000);
}

function stopAutoRefresh() {
  state.autoRefreshEnabled = false;
  clearInterval(state.autoRefreshTimer);
  state.autoRefreshTimer = null;
  $btnAutoRefresh.classList.remove('active');
  $autoRefreshLabel.textContent = 'Off';
  $autoRefreshCountdown.classList.add('hidden');
  showToast('⏹️', 'Auto-Refresh Off', 'Automatic job refresh has been disabled.');
}

function toggleAutoRefresh() {
  if (state.autoRefreshEnabled) stopAutoRefresh();
  else startAutoRefresh();
}

// ─── CSV Export ────────────────────────────────
function escapeCsv(val) {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

function exportToCSV() {
  const jobsToExport = state.filteredJobs.length > 0 ? state.filteredJobs : state.allJobs;
  if (jobsToExport.length === 0) {
    showToast('⚠️', 'Nothing to Export', 'Load some jobs first, then export.');
    return;
  }

  const headers = ['Title', 'Company', 'Platform', 'Type', 'Location', 'Salary', 'Tags', 'Posted', 'URL'];
  const rows = jobsToExport.map(j => [
    escapeCsv(j.title),
    escapeCsv(j.company),
    escapeCsv(j.platform),
    escapeCsv(j.type),
    escapeCsv(j.location),
    escapeCsv(j.salary),
    escapeCsv((j.tags || []).join(', ')),
    escapeCsv(j.postedAt ? new Date(j.postedAt).toLocaleDateString() : ''),
    escapeCsv(j.url),
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ai-video-jobs-${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  showToast('📅', 'Export Complete', `${jobsToExport.length} jobs saved as CSV.`);
}

// ─── Track new jobs for notifications ───────────────
function checkForNewJobs(freshJobs) {
  if (state.previousJobIds.size === 0) {
    freshJobs.forEach(j => state.previousJobIds.add(j.id));
    return;
  }
  const newJobs = freshJobs.filter(j => !state.previousJobIds.has(j.id));
  freshJobs.forEach(j => state.previousJobIds.add(j.id));
  if (newJobs.length > 0) {
    sendBrowserNotification(newJobs.length);
    showToast('✨', `${newJobs.length} New Job${newJobs.length > 1 ? 's' : ''}!`, `Fresh AI video ${newJobs.length > 1 ? 'jobs have' : 'job has'} just been added.`);
  }
}

// ─── Relative Time ───────────────────────────
function timeAgo(dateStr) {
  try {
    const now = new Date();
    const then = new Date(dateStr);
    if (isNaN(then.getTime())) return 'Recently';
    const diff = Math.max(0, now - then);
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${Math.max(1, mins)}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
  } catch {
    return 'Recently';
  }
}

// ─── Get company initials ─────────────────────
function getInitials(name) {
  if (!name) return '?';
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) return words[0][0] + words[1][0];
  return name.substring(0, 2);
}

// ─── Render one job card ──────────────────────
function createJobCard(job) {
  const clone = template.content.cloneNode(true);
  const card = clone.querySelector('.job-card');

  card.dataset.jobId = job.id;
  card.style.animationDelay = `${(state.displayedCount % state.batchSize) * 50}ms`;

  // Logo
  const logoImg = card.querySelector('.company-logo');
  const logoInitials = card.querySelector('.company-initials');
  if (job.logo) {
    logoImg.src = job.logo;
    logoImg.alt = job.company;
    logoImg.onerror = () => {
      logoImg.style.display = 'none';
      logoInitials.textContent = getInitials(job.company);
      logoInitials.style.display = 'flex';
    };
    logoInitials.style.display = 'none';
  } else {
    logoImg.style.display = 'none';
    logoInitials.textContent = getInitials(job.company);
  }

  // Platform badge
  const platformBadge = card.querySelector('.platform-badge');
  platformBadge.textContent = job.platform;
  platformBadge.style.background = `${job.platformColor}20`;
  platformBadge.style.color = job.platformColor;
  platformBadge.style.border = `1px solid ${job.platformColor}40`;

  // Type badge
  const typeBadge = card.querySelector('.job-type-badge');
  typeBadge.textContent = job.type;
  typeBadge.classList.add(job.isFreelance ? 'freelance' : 'remote');

  // Content
  card.querySelector('.job-title').textContent = job.title;
  card.querySelector('.job-company').textContent = job.company;
  card.querySelector('.job-location span').textContent = job.location;

  // Salary
  if (job.salary) {
    const salaryEl = card.querySelector('.job-salary');
    salaryEl.querySelector('span').textContent = job.salary;
    salaryEl.classList.remove('hidden');
  }

  // Description
  card.querySelector('.job-desc').textContent = job.description || 'No description available.';

  // Tags
  const tagsEl = card.querySelector('.job-tags');
  const tags = (job.tags || []).slice(0, 5);
  tags.forEach(tag => {
    if (!tag) return;
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = typeof tag === 'string' ? tag : tag.name || '';
    if (span.textContent) tagsEl.appendChild(span);
  });

  // Time
  card.querySelector('.job-time').textContent = timeAgo(job.postedAt);

  // Apply link
  const applyBtn = card.querySelector('.btn-apply');
  applyBtn.href = job.url || '#';

  // Bookmark button
  const bookmarkBtn = card.querySelector('.btn-bookmark');
  if (state.bookmarks.has(job.id)) bookmarkBtn.classList.add('active');
  bookmarkBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleBookmark(job.id, card);
  });

  return card;
}

// ─── Show States ──────────────────────────────
function showLoading() {
  $loadingState.classList.remove('hidden');
  $errorState.classList.add('hidden');
  $emptyState.classList.add('hidden');
  $jobsGrid.innerHTML = '';
  $loadMoreWrap.classList.add('hidden');
}

function showError(msg) {
  $loadingState.classList.add('hidden');
  $errorState.classList.remove('hidden');
  $emptyState.classList.add('hidden');
  $errorMessage.textContent = msg || 'Could not load jobs. Please check your connection.';
}

function showEmpty() {
  $loadingState.classList.add('hidden');
  $errorState.classList.add('hidden');
  $emptyState.classList.remove('hidden');
}

function hideAllStates() {
  $loadingState.classList.add('hidden');
  $errorState.classList.add('hidden');
  $emptyState.classList.add('hidden');
}

// ─── Filtering & Sorting ──────────────────────
function applyFilters() {
  let jobs = [...state.allJobs];

  // Type filter
  if (state.typeFilter === 'remote') {
    jobs = jobs.filter(j => !j.isFreelance);
  } else if (state.typeFilter === 'freelance') {
    jobs = jobs.filter(j => j.isFreelance);
  }

  // Platform filter
  if (state.platformFilter !== 'all') {
    jobs = jobs.filter(j => j.platform === state.platformFilter);
  }

  // Sort
  switch (state.sortBy) {
    case 'newest':
      jobs.sort((a, b) => new Date(b.postedAt) - new Date(a.postedAt));
      break;
    case 'oldest':
      jobs.sort((a, b) => new Date(a.postedAt) - new Date(b.postedAt));
      break;
    case 'platform':
      jobs.sort((a, b) => a.platform.localeCompare(b.platform));
      break;
    case 'salary':
      jobs.sort((a, b) => (b.salary ? 1 : 0) - (a.salary ? 1 : 0));
      break;
  }

  state.filteredJobs = jobs;
  state.displayedCount = 0;
  renderJobsBatch();
}

// ─── Render Jobs ──────────────────────────────
function renderJobsBatch() {
  hideAllStates();

  if (state.filteredJobs.length === 0) {
    showEmpty();
    $resultsInfo.textContent = '';
    return;
  }

  // Clear if first batch
  if (state.displayedCount === 0) {
    $jobsGrid.innerHTML = '';
  }

  const nextBatch = state.filteredJobs.slice(state.displayedCount, state.displayedCount + state.batchSize);
  nextBatch.forEach(job => {
    state.displayedCount++;
    $jobsGrid.appendChild(createJobCard(job));
  });

  $resultsInfo.textContent = `Showing ${Math.min(state.displayedCount, state.filteredJobs.length)} of ${state.filteredJobs.length} jobs`;

  // Show/hide load more
  if (state.displayedCount < state.filteredJobs.length) {
    $loadMoreWrap.classList.remove('hidden');
  } else {
    $loadMoreWrap.classList.add('hidden');
  }
}

// ─── Fetch Jobs from API ──────────────────────
async function fetchJobs(forceRefresh = false, isRetry = false) {
  showLoading();
  setStatus('connecting');

  // Update loading message for retries
  const $loadingText = document.querySelector('.loading-text');
  if ($loadingText) {
    $loadingText.textContent = isRetry
      ? 'Server is waking up, please wait...'
      : 'Surfing the web for AI video jobs...';
  }

  try {
    if (forceRefresh) {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 30000);
      await fetch(`${API_BASE}/refresh`, { method: 'POST', signal: ctrl.signal }).catch(() => {});
    }

    // 30-second timeout — gives server time to wake from sleep
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const url = `${API_BASE}/jobs?query=${encodeURIComponent(state.searchQuery)}&type=${state.typeFilter}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) throw new Error(`Server error: ${res.status}`);

    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Unknown error');

    state.allJobs = data.jobs || [];
    checkForNewJobs(state.allJobs);
    setStatus('online', data.cached);
    applyFilters();

  } catch (err) {
    console.error('Fetch error:', err);
    setStatus('offline');
    const isTimeout = err.name === 'AbortError';

    // Auto-retry once if it's the first attempt and it timed out
    if (isTimeout && !isRetry) {
      console.log('Timeout on first attempt — auto-retrying once...');
      return fetchJobs(forceRefresh, true);
    }

    showError(
      isTimeout
        ? 'Server took too long to respond. Please tap “Try Again”.'
        : 'Could not load jobs. Please check your connection and try again.'
    );
  }
}

// ─── Status ───────────────────────────────────
function setStatus(mode, cached = false) {
  $statusBadge.className = 'status-badge';
  if (mode === 'online') {
    $statusBadge.classList.add('online');
    $statusLabel.textContent = cached ? 'Cached' : 'Live';
  } else if (mode === 'offline') {
    $statusLabel.textContent = 'Offline';
  } else {
    $statusLabel.textContent = 'Connecting...';
  }
}

// ─── Bookmarks Panel ──────────────────────────
function toggleBookmarksPanel() {
  state.showingBookmarks = !state.showingBookmarks;
  if (state.showingBookmarks) {
    $bookmarksPanel.classList.remove('hidden');
    renderBookmarksPanel();
    $bookmarksPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    $bookmarksPanel.classList.add('hidden');
  }
}

function renderBookmarksPanel() {
  $bookmarksGrid.innerHTML = '';
  if (state.bookmarks.size === 0) {
    $bookmarksGrid.innerHTML = '<p style="color:var(--text-3);padding:20px;grid-column:1/-1">No saved jobs yet. Click the bookmark icon on any job card to save it.</p>';
    return;
  }
  if (state.allJobs.length === 0) {
    $bookmarksGrid.innerHTML = '<p style="color:var(--text-3);padding:20px;grid-column:1/-1">Load jobs first, then your saved ones will appear here.</p>';
    return;
  }
  const savedJobs = state.allJobs.filter(j => state.bookmarks.has(j.id));
  if (savedJobs.length === 0) {
    $bookmarksGrid.innerHTML = '<p style="color:var(--text-3);padding:20px;grid-column:1/-1">Your saved jobs are not in the current search results. Try refreshing.</p>';
    return;
  }
  savedJobs.forEach(job => $bookmarksGrid.appendChild(createJobCard(job)));
}

// ─── Check server status ────────────────────
async function checkStatus() {
  try {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${API_BASE}/status`, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ─── Refresh button ───────────────────────────
function startRefreshSpin() {
  const icon = $btnRefresh.querySelector('svg');
  icon.classList.add('spinning');
  $btnRefresh.disabled = true;
}

function stopRefreshSpin() {
  const icon = $btnRefresh.querySelector('svg');
  icon.classList.remove('spinning');
  $btnRefresh.disabled = false;
}

// ─── Event Listeners ──────────────────────────
$btnSearch.addEventListener('click', () => {
  state.searchQuery = $searchInput.value.trim() || 'AI video creation';
  $searchInput.blur(); // dismiss mobile keyboard to show results
  fetchJobs();
});

$searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    state.searchQuery = $searchInput.value.trim() || 'AI video creation';
    $searchInput.blur(); // dismiss mobile keyboard to show results
    fetchJobs();
  }
});

// Suggestion chips
document.querySelectorAll('.suggestion').forEach(btn => {
  btn.addEventListener('click', () => {
    const q = btn.dataset.q;
    $searchInput.value = q;
    state.searchQuery = q;
    fetchJobs();
  });
});

// Type filter chips
$typeChips.forEach(chip => {
  chip.addEventListener('click', () => {
    $typeChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    state.typeFilter = chip.dataset.type;
    applyFilters();
  });
});

// Sort & platform
$sortSelect.addEventListener('change', () => {
  state.sortBy = $sortSelect.value;
  applyFilters();
});

$platformSelect.addEventListener('change', () => {
  state.platformFilter = $platformSelect.value;
  applyFilters();
});

// Load more
$btnLoadMore.addEventListener('click', () => {
  renderJobsBatch();
});

// Bookmarks
$btnBookmarks.addEventListener('click', toggleBookmarksPanel);
$btnCloseBookmarks.addEventListener('click', () => {
  state.showingBookmarks = false;
  $bookmarksPanel.classList.add('hidden');
});

// Refresh
$btnRefresh.addEventListener('click', async () => {
  startRefreshSpin();
  await fetchJobs(true);
  stopRefreshSpin();
});

// Retry
$btnRetry.addEventListener('click', () => fetchJobs());

// Notifications
$btnNotify.addEventListener('click', toggleNotifications);

// Export CSV
$btnExport.addEventListener('click', exportToCSV);

// Auto-refresh
$btnAutoRefresh.addEventListener('click', toggleAutoRefresh);

// ─── Init ─────────────────────────────────────
async function init() {
  loadBookmarks();

  // Register lightweight service worker for mobile install & notifications
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Check server status first
  const status = await checkStatus();
  if (status) {
    if (status.hasJSearchKey) {
      console.log('✅ JSearch API connected — LinkedIn/Indeed/Glassdoor jobs available');
    } else {
      console.warn('⚠️ JSearch API key not set — add to .env for LinkedIn/Indeed jobs. See .env.example');
    }
  }

  await fetchJobs();
}

init();
