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

// Strict AI video creation & directly related roles filter.
// Prevents generic non-AI video roles (e.g. plain YouTube editors), generic tech/corp roles
// (e.g. GitLab SWEs, Conveo data scientists), and company-name false positives (e.g. "Pika" engineers).
function isAIVideoJob(title = '', description = '', tags = []) {
  const cleanTitle = String(title || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cleanDesc = String(description || '').replace(/<[^>]*>/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
  const cleanTags = Array.isArray(tags)
    ? tags.map(t => (typeof t === 'string' ? t : t?.name || '')).join(' ').toLowerCase()
    : '';
  const body = `${cleanDesc} ${cleanTags}`;

  if (!cleanTitle) return false;

  // 1. Reject freelancer self-promotion ads (offering services instead of hiring)
  if (/^i\s+(provide|will|offer|am\s+a|can\s+create|can\s+edit)\b/i.test(cleanTitle)) {
    return false;
  }

  // 2. Hard reject unrelated job families in the title
  const excludedTitleRe = /\b(account\s+executive|sales\s+(rep|manager|development|lead)|sdr|bdr|recruiter|recruitment|people\s+operations|human\s+resources|customer\s+(service|support|success)|service\s+desk|office\s+assistant|solicitor|lawyer|attorney|paralegal|accountant|bookkeeper|payments?\s+operations|physiologist|cardiac|patient\s+care|security\s+systems|data\s+scientist|data\s+analyst|data\s+engineer|product\s+manager|project\s+manager|program\s+manager|product\s+designer|brand\s+designer|graphic\s+designer(?!.*ai\s*video)|ui\/?ux|backend\s+engineer|frontend\s+engineer|full[- ]?stack|software\s+engineer|research\s+engineer|video\s+vision|computer\s+vision|video\s+collection|ai\s+trainer|rails\s+engineer|wordpress|unity\s+(dev|multiplayer)|growth\s+engineer|engineering\s+manager|head\s+of\s+engineer\w*|staff\s+engineer|principal\s+engineer|field\s+application|support\s+engineer|seo|search\s+rankings?|link\s+building|chatbot|booking\s+prompt|audio\s+echo|tutor|annotator|physical\s+ai|rigger|matte\s+painter|concept\s+art\w*|model\s+artist|storyboard\s+artist)\b/i;
  if (excludedTitleRe.test(cleanTitle)) {
    return false;
  }

  // 3. Direct AI + Video match in the title (strongest signal)
  const titleHasAI = /\b(ai|gen[- ]?ai|generative\s+ai|artificial\s+intelligence|sora|runway|kling|heygen|synthesia|veo|luma|pika|hailuo|minimax|comfyui|d-id)\b/i.test(cleanTitle);
  const titleHasVideo = /\b(video|videos|videograph\w*|reels?|short[- ]?form|vsl|ugc|music\s+video|film\w*|cinema\w*|cinematic|animat\w*|motion\s+graphic\w*|motion\s+design\w*|vfx|storybook|avatar|talking\s+head|text[- ]to[- ]video|image[- ]to[- ]video|video[- ]to[- ]video)\b/i.test(cleanTitle);

  if (titleHasAI && titleHasVideo) {
    return true;
  }

  // 4. Reject if title has NO video/creative-production role word at all
  //    (blocks generic "Social Media Manager", "Content Writer", "Marketing Lead", etc.
  //    that only mention AI video in boilerplate company descriptions)
  if (!titleHasVideo) {
    return false;
  }

  // 5. Title has a video role word: require explicit AI video tool or phrase in description/tags
  const aiVideoPhraseRe = /\b(ai[- ]generated\s+video\w*|ai[- ]video\s*(creation|generation|editing|editor|creator|producer|production|generator|content|ads?|workflows?|tools?|specialist|pipeline|eval\w*|training|reels?|ugc)?|video[- ]ai|generative\s+(ai\s+)?video\w*|gen[- ]?ai\s+video\w*|text[- ]to[- ]video|image[- ]to[- ]video|video[- ]to[- ]video|ai\s+ugc|ai\s+reels?|ai\s+film\w*|ai\s+animat\w*|ai\s+avatar\w*|ai\s+cinematic|ai\s+lip[- ]?sync|lip[- ]?sync\s+ai)\b/i;
  const aiVideoToolRe = /\b(heygen|synthesia|kling(\s+ai)?|veo\s*[23]?|sora(\s+2)?|runway\s*(ml|gen[- ]?[234]|ai)|luma\s*(dream\s*machine|ray|ai)|pika\s*(labs|art|ai)|hailuo|minimax\s*(video|hailuo)|wan\s*2\.\d|seedance|midjourney\s+video|capcut\s+ai|d-id|colossyan|elai\.io|invideo\s+ai|pictory|fliki|opus\s*clip|submagic|krea(\.ai)?|hedra|comfyui|stable\s+video)\b/i;

  return aiVideoPhraseRe.test(body) || aiVideoToolRe.test(body);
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
      .filter(j => isAIVideoJob(j.title, j.description, j.tags))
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
      .filter(j => isAIVideoJob(j.position, j.description, j.tags))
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
    return items
      .map(item => {
        const title = item.title?.[0] || 'Upwork Gig';
        const rawDesc = item.description?.[0] || '';
        const link = item.link?.[0] || '#';
        const pubDate = item.pubDate?.[0] || new Date().toISOString();
        const budget = item['budget']?.[0] || null;
        return { title, rawDesc, link, pubDate, budget };
      })
      .filter(item => isAIVideoJob(item.title, item.rawDesc, ['upwork']))
      .map(item => {
        const safeLink = item.link && item.link !== '#' ? item.link : '';
        return normalizeJob({
          id: `upwork-${safeLink ? Buffer.from(safeLink).toString('base64').substring(0, 12) : Date.now()}`,
          title: item.title,
          company: 'Upwork Client',
          location: 'Remote',
          type: 'Freelance',
          platform: 'Upwork',
          platformColor: '#14a800',
          salary: item.budget,
          tags: ['freelance', 'ai video'],
          description: truncate(item.rawDesc),
          url: safeLink || '#',
          postedAt: item.pubDate,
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
      .filter(p => isAIVideoJob(p.title, p.description, p.jobs?.map(j => j.name) || []))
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
    return jobs
      .filter(j => isAIVideoJob(j.job_title, j.job_description, j.job_required_skills || []))
      .map(j => normalizeJob({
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
      description: truncate(j.job_description),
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
      .filter(item => {
        const rawTitle = item.title?.[0] || '';
        // Strip company prefix ("Company Name: Role Title") so company names like "Lightbox Animation" don't false-match
        const roleTitle = rawTitle.includes(':') ? rawTitle.split(':').slice(1).join(':').trim() : rawTitle;
        return isAIVideoJob(roleTitle, item.description?.[0] || '', []);
      })
      .map(item => {
        const title = item.title?.[0] || '';
        const region = item.region?.[0] || 'Worldwide';
        const rawDesc = item.description?.[0] || '';
        const rawLink = item.link?.[0] || '#';
        // Some RSS feeds return absolute URLs, others return paths
        const fullUrl = rawLink.startsWith('http') ? rawLink : `https://weworkremotely.com${rawLink}`;
        return normalizeJob({
          id: `wwr-${rawLink !== '#' ? Buffer.from(rawLink).toString('base64').substring(0, 12) : Date.now()}`,
          title: title.includes(':') ? title.split(':').slice(1).join(':').trim() : title.trim(),
          company: title.includes(':') ? title.split(':')[0]?.trim() : 'WWR Company',
          location: region,
          type: 'Remote',
          platform: 'WeWorkRemotely',
          platformColor: '#1d72aa',
          description: truncate(rawDesc),
          url: fullUrl,
          postedAt: item.pubDate?.[0] || new Date().toISOString(),
          tags: ['remote', 'ai video'],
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
      .filter(j => isAIVideoJob(j.jobTitle, j.jobDescription || j.jobExcerpt, j.jobIndustry || []))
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
    const res = await axios.get('https://himalayas.app/jobs/api/search', {
      params: { q: query },
      headers: { 'User-Agent': 'AIVideoJobsApp/1.0' },
      timeout: 8000,
    });
    const jobs = res.data?.jobs || [];
    return jobs
      .filter(j => {
        const tags = (j.categories || []).map(c => c.replace(/-/g, ' '));
        return isAIVideoJob(j.title, `${j.excerpt || ''} ${j.description || ''}`, tags);
      })
      .map(j => {
        const rawLink = j.applicationLink || j.guid || '#';
        const postedMs = typeof j.pubDate === 'number'
          ? (j.pubDate < 1e12 ? j.pubDate * 1000 : j.pubDate)
          : Date.parse(j.pubDate) || Date.now();
        const location = Array.isArray(j.locationRestrictions) && j.locationRestrictions.length > 0
          ? j.locationRestrictions.slice(0, 2).join(', ') + (j.locationRestrictions.length > 2 ? ' +' : '')
          : 'Worldwide';
        const salary = (j.minSalary && !isNaN(j.minSalary))
          ? `${j.currency ? j.currency + ' ' : '$'}${Number(j.minSalary).toLocaleString()}${j.maxSalary ? ' - ' + Number(j.maxSalary).toLocaleString() : ''}${j.salaryPeriod ? ' / ' + j.salaryPeriod : ''}`
          : null;
        const idSlug = j.guid ? Buffer.from(j.guid).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(-16) : Date.now();
        return normalizeJob({
          id: `himalayas-${idSlug}`,
          title: j.title,
          company: j.companyName || 'Himalayas Company',
          location,
          type: j.employmentType && /contract|freelance/i.test(j.employmentType) ? 'Contract' : 'Remote',
          platform: 'Himalayas',
          platformColor: '#8b5cf6',
          salary,
          tags: (j.categories || []).slice(0, 5).map(c => c.replace(/-/g, ' ')),
          description: truncate(j.excerpt || j.description),
          url: rawLink,
          postedAt: new Date(postedMs).toISOString(),
          logo: j.companyLogo || null,
          isFreelance: !!(j.employmentType && /freelance/i.test(j.employmentType)),
        });
      });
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

  // Fetch from all sources in parallel using AI-video-specific queries
  // (Single AI video tool names work much better on Freelancer.com than multi-word OR queries.)
  const allFetches = [
    fetchRemotiveJobs(query),
    fetchRemoteOKJobs(query),
    fetchWWRJobs(),
    fetchUpworkJobs(query),
    fetchJSearchJobs(query),
    // Himalayas (working /jobs/api/search endpoint)
    fetchHimalayasJobs(query),
    fetchHimalayasJobs('AI video editor'),
    fetchHimalayasJobs('generative AI video'),
    // Freelancer.com targeted AI video tool queries (high precision!)
    fetchFreelancerJobs('heygen'),
    fetchFreelancerJobs('runway'),
    fetchFreelancerJobs('kling'),
    fetchFreelancerJobs('veo'),
    fetchFreelancerJobs('luma'),
    fetchFreelancerJobs('sora'),
    fetchFreelancerJobs('synthesia'),
    fetchFreelancerJobs(query),
    // Jobicy
    fetchJobicyJobs(query),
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

  // Only cache non-empty results so transient network blips don't poison the cache for 10 mins
  if (deduplicated.length > 0) {
    cache.set(cacheKey, deduplicated);
  }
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
