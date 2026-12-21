require('dotenv').config();
const express = require('express');
const axios = require('axios');
const xml2js = require('xml2js');
const cors = require('cors');
const NodeCache = require('node-cache');
const path = require('path');

const app = express();
const cache = new NodeCache({ stdTTL: 600 }); // cache 10 mins
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname)); // serve CSS, JS, assets from root

// ─── Serve frontend from root ────────────────────────────────
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ─── Helpers ────────────────────────────────────────────────

// Safe description truncator — strips HTML, clips at maxLen, adds ... only if clipped
function truncate(str, maxLen = 200) {
  if (!str) return '';
  const clean = String(str).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? clean.substring(0, maxLen) + '...' : clean;
}

function normalizeJob(job) {
  return {
    id: job.id || `job-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
    title: (job.title || 'Untitled').trim(),
    company: (job.company || 'Unknown Company').trim(),
    location: job.location || 'Remote',
    type: job.type || 'Remote',
    platform: job.platform || 'Other',
    platformColor: job.platformColor || '#6b7280',
    salary: job.salary || null,
    tags: Array.isArray(job.tags) ? job.tags.filter(Boolean) : [],
    description: job.description || '',
    url: job.url || '#',
    postedAt: job.postedAt || new Date().toISOString(),
    logo: job.logo || null,
    isFreelance: !!job.isFreelance,
  };
}

function isAIVideoJob(title = '', description = '') {
  const text = `${title} ${description}`.toLowerCase();
  const keywords = [
    'ai video', 'video ai', 'video creator', 'video creation', 'video editor',
    'video production', 'ai content', 'video content', 'motion graphic',
    'animation', 'video generative', 'sora', 'runway', 'pika', 'heygen',
    'synthesia', 'video generation', 'ai animator', 'video marketing',
    'reels', 'short-form video', 'youtube', 'tiktok video', 'video strategy',
    'videographer', 'video specialist', 'video manager', 'video producer',
    'ai generated video', 'generative video', 'text to video', 'video automation',
    'video editing', 'after effects', 'premiere', 'davinci'
  ];
  return keywords.some(kw => text.includes(kw));
}

// ─── Source 1: Remotive (Free API) ───────────────────────────
async function fetchRemotiveJobs(query) {
  try {
    const res = await axios.get('https://remotive.com/api/remote-jobs', {
      params: { search: query, limit: 50 },
      timeout: 8000,
    });
    const jobs = res.data?.jobs || [];
    return jobs
      .filter(j => isAIVideoJob(j.title, j.description))
      .map(j => normalizeJob({
        id: `remotive-${j.id}`,
        title: j.title,
        company: j.company_name,
        location: j.candidate_required_location || 'Worldwide',
        type: 'Remote',
        platform: 'Remotive',
        platformColor: '#10b981',
        salary: j.salary || null,
        tags: j.tags || [],
        description: truncate(j.description),
        url: j.url || '#',
        postedAt: j.publication_date,
        logo: j.company_logo,
        isFreelance: false,
      }));
  } catch (e) {
    console.warn('Remotive fetch failed:', e.message);
    return [];
  }
}

// ─── Source 2: RemoteOK (Free API) ───────────────────────────
async function fetchRemoteOKJobs(query) {
  try {
    const res = await axios.get('https://remoteok.com/api', {
      headers: { 'User-Agent': 'AIVideoJobsApp/1.0' },
      timeout: 8000,
    });
    const jobs = (res.data || []).filter(j => j.position); // skip legal notice at index 0
    return jobs
      .filter(j => isAIVideoJob(j.position, j.description))
      .slice(0, 30)
      .map(j => normalizeJob({
        id: `remoteok-${j.id}`,
        title: j.position,
        company: j.company,
        location: 'Remote',
        type: 'Remote',
        platform: 'RemoteOK',
        platformColor: '#06b6d4',
        salary: j.salary || null,
        tags: j.tags || [],
        description: truncate(j.description),
        url: j.url || '#',
        postedAt: j.date,
        logo: j.company_logo,
        isFreelance: false,
      }));
  } catch (e) {
    console.warn('RemoteOK fetch failed:', e.message);
    return [];
  }
}

// ─── Source 3: Upwork RSS Feed ────────────────────────────────
async function fetchUpworkJobs(query) {
  try {
    const searchQuery = encodeURIComponent(query);
    const rssUrl = `https://www.upwork.com/ab/feed/jobs/rss?q=${searchQuery}&sort=recency&paging=0%3B20&api_params=1&securityToken=`;
    const res = await axios.get(rssUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml',
      },
      timeout: 8000,
    });
    const parsed = await xml2js.parseStringPromise(res.data);
    const items = parsed?.rss?.channel?.[0]?.item || [];
    return items.map(item => {
      const title = item.title?.[0] || 'Upwork Gig';
      const desc = (item.description?.[0] || '').replace(/<[^>]*>/g, '').substring(0, 200) + '...';
      const link = item.link?.[0] || '#';
      const pubDate = item.pubDate?.[0] || new Date().toISOString();
      const budget = item['budget']?.[0] || null;
      const safeLink = link && link !== '#' ? link : '';
      return normalizeJob({
        id: `upwork-${safeLink ? Buffer.from(safeLink).toString('base64').substring(0, 12) : Date.now()}`,
        title,
        company: 'Upwork Client',
        location: 'Remote',
        type: 'Freelance',
        platform: 'Upwork',
        platformColor: '#14a800',
        salary: budget,
        tags: ['freelance', 'video'],
        description: truncate(desc),
        url: safeLink || '#',
        postedAt: pubDate,
        isFreelance: true,
      });
    });
  } catch (e) {
    console.warn('Upwork RSS fetch failed:', e.message);
    return [];
  }
}

// ─── Source 4: Freelancer.com (public RSS) ───────────────────
async function fetchFreelancerJobs(query) {
  try {
    const searchQuery = encodeURIComponent(query);
    const apiUrl = `https://www.freelancer.com/api/projects/0.1/projects/active/?query=${searchQuery}&job_details=true&limit=20`;
    const res = await axios.get(apiUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible)',
        'Freelancer-OAuth-V1': 'public',
      },
      timeout: 8000,
    });
    const projects = res.data?.result?.projects || [];
    return projects
      .filter(p => isAIVideoJob(p.title, p.description))
      .map(p => normalizeJob({
        id: `freelancer-${p.id}`,
        title: p.title,
        company: 'Freelancer Client',
        location: 'Remote',
        type: 'Freelance',
        platform: 'Freelancer',
        platformColor: '#ff6c37',
        salary: (p.budget?.minimum && p.budget?.maximum)
          ? `$${p.budget.minimum} - $${p.budget.maximum}`
          : null,
        tags: p.jobs?.map(j => j.name).filter(Boolean) || ['freelance'],
        description: truncate(p.description),
        url: `https://www.freelancer.com/projects/${p.seo_url}`,
        postedAt: new Date(p.time_submitted * 1000).toISOString(),
        isFreelance: true,
      }));
  } catch (e) {
    console.warn('Freelancer fetch failed:', e.message);
    return [];
  }
}

// ─── Source 5: JSearch API (RapidAPI) ─────────────────────────
async function fetchJSearchJobs(query) {
  const apiKey = process.env.JSEARCH_API_KEY;
  if (!apiKey || apiKey === 'your_jsearch_api_key_here') {
    console.warn('JSearch API key not set — skipping (LinkedIn/Indeed/Glassdoor jobs)');
    return [];
  }
  try {
    const res = await axios.get('https://jsearch.p.rapidapi.com/search', {
      params: {
        query: `${query} remote`,
        page: '1',
        num_pages: '2',
        date_posted: 'week',
        remote_jobs_only: 'true',
      },
      headers: {
        'x-rapidapi-host': 'jsearch.p.rapidapi.com',
        'x-rapidapi-key': apiKey,
      },
      timeout: 10000,
    });
    const jobs = res.data?.data || [];
    return jobs.map(j => normalizeJob({
      id: `jsearch-${j.job_id}`,
      title: j.job_title,
      company: j.employer_name,
      location: j.job_city ? `${j.job_city}, ${j.job_country}` : 'Remote',
      type: j.job_is_remote ? 'Remote' : 'On-site',
      platform: j.job_publisher || 'LinkedIn',
      platformColor: j.job_publisher === 'LinkedIn' ? '#0a66c2' :
        j.job_publisher === 'Indeed' ? '#003a9b' : '#6366f1',
      salary: j.job_min_salary ? `$${j.job_min_salary.toLocaleString()} - $${j.job_max_salary?.toLocaleString()}` : null,
      tags: j.job_required_skills?.slice(0, 5) || [],
      description: (j.job_description || '').substring(0, 200) + '...',
      url: j.job_apply_link,
      postedAt: j.job_posted_at_datetime_utc,
      logo: j.employer_logo,
      isFreelance: false,
    }));
  } catch (e) {
    console.warn('JSearch fetch failed:', e.message);
    return [];
  }
}

// ─── Source 6: We Work Remotely (RSS) ────────────────────────
async function fetchWWRJobs() {
  try {
    const rssUrl = 'https://weworkremotely.com/categories/remote-design-jobs.rss';
    const res = await axios.get(rssUrl, { timeout: 8000 });
    const parsed = await xml2js.parseStringPromise(res.data);
    const items = parsed?.rss?.channel?.[0]?.item || [];
    return items
      .filter(item => isAIVideoJob(item.title?.[0] || '', item.description?.[0] || ''))
      .map(item => {
        const title = item.title?.[0] || '';
        const region = item.region?.[0] || 'Worldwide';
        const desc = (item.description?.[0] || '').replace(/<[^>]*>/g, '').substring(0, 200) + '...';
        const rawLink = item.link?.[0] || '#';
        // Some RSS feeds return absolute URLs, others return paths
        const fullUrl = rawLink.startsWith('http') ? rawLink : `https://weworkremotely.com${rawLink}`;
        return normalizeJob({
          id: `wwr-${rawLink !== '#' ? Buffer.from(rawLink).toString('base64').substring(0, 12) : Date.now()}`,
          title: title.replace(/^[\w\W]+?:/, '').trim(),
          company: title.split(':')[0]?.trim() || 'WWR Company',
          location: region,
          type: 'Remote',
          platform: 'WeWorkRemotely',
          platformColor: '#1d72aa',
          description: truncate(desc),
          url: fullUrl,
          postedAt: item.pubDate?.[0] || new Date().toISOString(),
          tags: ['remote', 'design'],
          isFreelance: false,
        });
      });
  } catch (e) {
    console.warn('WeWorkRemotely fetch failed:', e.message);
    return [];
  }
}

// ─── Source 7: Jobicy (Free Remote Jobs API) ─────────────────
async function fetchJobicyJobs(query) {
  try {
    const res = await axios.get('https://jobicy.com/api/v2/remote-jobs', {
      params: { count: 50, tag: 'video', keyword: query },
      timeout: 8000,
    });
    const jobs = res.data?.jobs || [];
    return jobs
      .filter(j => isAIVideoJob(j.jobTitle, j.jobExcerpt))
      .map(j => normalizeJob({
        id: `jobicy-${j.id}`,
        title: j.jobTitle,
        company: j.companyName,
        location: j.jobGeo || 'Worldwide',
        type: 'Remote',
        platform: 'Jobicy',
        platformColor: '#f97316',
        salary: (j.annualSalaryMin && !isNaN(j.annualSalaryMin))
          ? `$${Number(j.annualSalaryMin).toLocaleString()} - $${Number(j.annualSalaryMax || j.annualSalaryMin).toLocaleString()}`
          : null,
        tags: Array.isArray(j.jobIndustry) ? j.jobIndustry : [],
        description: truncate(j.jobExcerpt),
        url: j.url,
        postedAt: j.pubDate,
        logo: j.companyLogo,
        isFreelance: false,
      }));
  } catch (e) {
    console.warn('Jobicy fetch failed:', e.message);
    return [];
  }
}

// ─── Source 8: Himalayas (Remote Jobs) ───────────────────────
async function fetchHimalayasJobs(query) {
  try {
    const res = await axios.get('https://himalayas.app/api/jobs', {
      params: { q: query, limit: 30 },
      headers: { 'User-Agent': 'AIVideoJobsApp/1.0' },
      timeout: 8000,
    });
    const jobs = res.data?.jobs || [];
    return jobs
      .filter(j => isAIVideoJob(j.title, j.description))
      .map(j => normalizeJob({
        id: `himalayas-${j.id}`,
        title: j.title,
        company: j.company?.name || 'Himalayas Company',
        location: j.location || 'Remote',
        type: 'Remote',
        platform: 'Himalayas',
        platformColor: '#8b5cf6',
        salary: j.salary || null,
        tags: j.skills?.slice(0, 5) || [],
        description: truncate(j.description),
        url: j.applicationLink || j.url || '#',
        postedAt: j.createdAt,
        logo: j.company?.logo || null,
        isFreelance: false,
      }));
  } catch (e) {
    console.warn('Himalayas fetch failed:', e.message);
    return [];
  }
}

// ─── Deduplication ───────────────────────────────────────────
function deduplicateJobs(jobs) {
  const seen = new Set();
  return jobs.filter(job => {
    const key = `${job.title.toLowerCase().trim()}-${job.company.toLowerCase().trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ─── Main API endpoint ────────────────────────────────────────
app.get('/api/jobs', async (req, res) => {
  const query = req.query.query || 'AI video creation';
  const type = req.query.type || 'all'; // all | remote | freelance
  const cacheKey = `jobs-${query}-${type}`;

  const cached = cache.get(cacheKey);
  if (cached) {
    return res.json({ success: true, cached: true, count: cached.length, jobs: cached });
  }

  console.log(`🔍 Fetching jobs for: "${query}" [type: ${type}]`);

  // Fetch from all sources in parallel
  // Note: WWR is not query-dependent so we only call it once
  const allFetches = [
    fetchRemotiveJobs(query),
    fetchRemoteOKJobs(query),
    fetchWWRJobs(),                          // query-independent, call once
    fetchUpworkJobs(query),
    fetchFreelancerJobs(query),
    fetchJobicyJobs(query),
    fetchHimalayasJobs(query),
    fetchJSearchJobs(query),
    // Secondary query pass for Remotive & Upwork only (most query-sensitive)
    fetchRemotiveJobs('AI video editor'),
    fetchUpworkJobs('video content creator'),
  ];

  const results = await Promise.allSettled(allFetches);
  let allJobs = results.flatMap(r => r.status === 'fulfilled' ? r.value : []);

  // Apply type filter
  if (type === 'remote') {
    allJobs = allJobs.filter(j => !j.isFreelance);
  } else if (type === 'freelance') {
    allJobs = allJobs.filter(j => j.isFreelance);
  }

  const deduplicated = deduplicateJobs(allJobs);

  // Sort by newest first
  deduplicated.sort((a, b) => new Date(b.postedAt) - new Date(a.postedAt));

  cache.set(cacheKey, deduplicated);
  console.log(`✅ Found ${deduplicated.length} jobs`);

  res.json({
    success: true,
    cached: false,
    count: deduplicated.length,
    jobs: deduplicated,
  });
});

// ─── Clear cache endpoint ─────────────────────────────────────
app.post('/api/refresh', (req, res) => {
  cache.flushAll();
  res.json({ success: true, message: 'Cache cleared. Next request will fetch fresh jobs.' });
});

// ─── Status endpoint ──────────────────────────────────────────
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    hasJSearchKey: !!(process.env.JSEARCH_API_KEY && process.env.JSEARCH_API_KEY !== 'your_jsearch_api_key_here'),
    cacheStats: cache.getStats(),
    sources: ['Remotive', 'RemoteOK', 'WeWorkRemotely', 'Upwork RSS', 'Freelancer.com', 'Jobicy', 'Himalayas', 'JSearch (LinkedIn/Indeed/Glassdoor)'],
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 AI Video Jobs Server running on port ${PORT}`);
  console.log(`📡 Sources: Remotive, RemoteOK, WeWorkRemotely, Upwork, Freelancer, Jobicy, Himalayas, JSearch`);
  const hasKey = process.env.JSEARCH_API_KEY && process.env.JSEARCH_API_KEY !== 'your_jsearch_api_key_here';
  console.log(`🔑 JSearch API: ${hasKey ? '✅ Connected (LinkedIn/Indeed/Glassdoor)' : '⚠️  No key — add to .env for more jobs'}`);
  console.log(`\n🌐 Open http://localhost:${PORT} in your browser\n`);

  // ─── Keep-alive ping (only when deployed with a public URL) ─
  const publicBase =
    process.env.RENDER_EXTERNAL_URL ||
    process.env.SELF_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null);

  if (publicBase) {
    const selfUrl = `${publicBase.replace(/\/+$/, '')}/api/status`;
    console.log(`💓 Keep-alive enabled for ${selfUrl}`);
    setInterval(async () => {
      try {
        await axios.get(selfUrl, { timeout: 10000 });
        console.log(`💓 Keep-alive ping OK — ${new Date().toISOString()}`);
      } catch (e) {
        console.log(`⚠️  Keep-alive ping failed: ${e.message}`);
      }
    }, 10 * 60 * 1000); // every 10 minutes
  }
});
