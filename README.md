# 🎬 AI Video Jobs — Remote & Freelance Hub

> Discover AI video creation jobs from across the internet — aggregated in real-time from 6+ platforms.

## 🚀 Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start

# 3. Open in browser
# → http://localhost:3000
```

## 🌐 Job Sources

| Platform | Type | API |
|----------|------|-----|
| [Remotive](https://remotive.com) | Remote tech jobs | Free JSON API |
| [RemoteOK](https://remoteok.com) | Remote jobs | Free JSON API |
| [WeWorkRemotely](https://weworkremotely.com) | Remote jobs | Free RSS |
| [Upwork](https://upwork.com) | Freelance gigs | Free RSS |
| [Freelancer.com](https://freelancer.com) | Freelance projects | Free REST API |
| [JSearch](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch) | LinkedIn/Indeed/Glassdoor | RapidAPI (free tier) |

## 🔑 Add JSearch API Key (Optional but Recommended)

The JSearch API unlocks LinkedIn, Indeed, Glassdoor, and ZipRecruiter listings.

1. Sign up free at: https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch
2. Copy your API key
3. Open `.env` and replace `your_jsearch_api_key_here` with your key
4. Restart the server

**Free tier:** 500 requests/month — more than enough for personal use.

## ⚡ Features

- 🔍 **Live search** with keyword filtering
- 🏷️ **Filter** by Remote, Freelance, or All
- 📊 **Sort** by Newest, Platform, or Salary
- 🖥️ **Platform filter** to browse specific job boards
- 📌 **Bookmark** jobs to save for later (persisted locally)
- 🔄 **Refresh** to fetch fresh listings
- ⚡ **10-minute caching** to avoid hammering APIs

## 🛠️ Development

```bash
# Auto-restart on file changes (requires nodemon)
npm run dev
```

## 📁 Project Structure

```
ai-video-jobs/
├── server.js      ← Node.js/Express backend
├── index.html     ← Frontend UI
├── styles.css     ← Premium dark UI styles
├── app.js         ← Frontend logic
├── .env           ← Your API keys (don't share!)
└── package.json
```
