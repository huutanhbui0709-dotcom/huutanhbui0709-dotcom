import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data.json');

function buildHeaders(token, accept = 'application/vnd.github+json') {
  const headers = {
    'User-Agent': 'profile-svg-cards',
    Accept: accept,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'profile-svg-cards' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

function computeStreaks(days) {
  if (!days.length) {
    return {
      totalContributions: 0,
      rangeStart: '',
      rangeEnd: '',
      currentStreak: 0,
      currentStart: '',
      currentEnd: '',
      longestStreak: 0,
      longestStart: '',
      longestEnd: '',
      longestStreakDates: [],
    };
  }

  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const totalContributions = sorted.reduce((acc, d) => acc + d.count, 0);

  let longestStreak = 0;
  let longestStart = '';
  let longestEnd = '';
  let bestRunDates = [];

  let runLen = 0;
  let runStart = '';
  let runDates = [];

  for (const day of sorted) {
    if (day.count > 0) {
      if (runLen === 0) runStart = day.date;
      runLen += 1;
      runDates.push(day.date);
      if (runLen >= longestStreak) {
        longestStreak = runLen;
        longestStart = runStart;
        longestEnd = day.date;
        bestRunDates = [...runDates];
      }
    } else {
      runLen = 0;
      runStart = '';
      runDates = [];
    }
  }

  // Current streak: check from last day, allowing today to be 0 if yesterday > 0
  let currentStreak = 0;
  let currentStart = '';
  let currentEnd = '';
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].count === 0) {
    idx -= 1;
  }
  if (idx >= 0 && sorted[idx].count > 0) {
    currentEnd = sorted[idx].date;
    while (idx >= 0 && sorted[idx].count > 0) {
      currentStreak += 1;
      currentStart = sorted[idx].date;
      idx -= 1;
    }
  }

  return {
    totalContributions,
    rangeStart: sorted[0].date,
    rangeEnd: sorted[sorted.length - 1].date,
    currentStreak,
    currentStart,
    currentEnd,
    longestStreak,
    longestStart,
    longestEnd,
    longestStreakDates: bestRunDates,
  };
}

async function fetchPublicCalendar(username) {
  const html = await fetchText(`https://github.com/users/${encodeURIComponent(username)}/contributions`);

  const tipMap = new Map();
  const tipRegex = /<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  for (const m of html.matchAll(tipRegex)) {
    const id = m[1];
    const text = m[2].trim();
    let count = 0;
    const numMatch = text.match(/^(\d+)\s+contribution/);
    if (numMatch) {
      count = Number(numMatch[1]);
    }
    tipMap.set(id, count);
  }

  const days = [];
  const tdRegex = /<td[^>]*data-date="([^"]+)"[^>]*id="([^"]+)"[^>]*data-level="(\d+)"[^>]*>/g;
  for (const m of html.matchAll(tdRegex)) {
    const date = m[1];
    const id = m[2];
    const level = Number(m[3]);
    const count = tipMap.has(id) ? tipMap.get(id) : level > 0 ? level : 0;
    days.push({ date, level, count });
  }

  // Fallback if attribute order differs
  if (days.length === 0) {
    const tdTagRegex = /<td\b[^>]*data-date="[^"]+"[^>]*>/g;
    for (const m of html.matchAll(tdTagRegex)) {
      const tag = m[0];
      const date = tag.match(/data-date="([^"]+)"/)?.[1];
      const id = tag.match(/id="([^"]+)"/)?.[1];
      const level = Number(tag.match(/data-level="(\d+)"/)?.[1] || 0);
      if (date) {
        const count = id && tipMap.has(id) ? tipMap.get(id) : level;
        days.push({ date, level, count });
      }
    }
  }

  const totalMatch = html.match(/([0-9,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const declaredTotal = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : null;

  const sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return { days: sortedDays, declaredTotal };
}

async function fetchViaGraphQL(username, token) {
  const query = `
    query($login: String!) {
      user(login: $login) {
        login
        name
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: UPDATED_AT, direction: DESC }) {
          totalCount
          nodes {
            name
            description
            url
            homepageUrl
            stargazerCount
            forkCount
            primaryLanguage { name color }
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node { name color }
              }
            }
          }
        }
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetchJson('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      ...buildHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (res.errors?.length) {
    throw new Error(`GraphQL error: ${res.errors.map((e) => e.message).join('; ')}`);
  }

  const u = res.data?.user;
  if (!u) throw new Error(`User ${username} not found via GraphQL`);

  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  const days = [];
  for (const w of u.contributionsCollection.contributionCalendar.weeks) {
    for (const d of w.contributionDays) {
      days.push({
        date: d.date,
        count: d.contributionCount,
        level: levelMap[d.contributionLevel] ?? 0,
      });
    }
  }

  const langMap = new Map();
  let totalStars = 0;
  const repoDetails = {};

  for (const repo of u.repositories.nodes) {
    totalStars += repo.stargazerCount;
    repoDetails[repo.name] = {
      name: repo.name,
      description: repo.description,
      url: repo.url,
      homepage: repo.homepageUrl,
      stars: repo.stargazerCount,
      forks: repo.forkCount,
      language: repo.primaryLanguage?.name || null,
    };
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      langMap.set(name, (langMap.get(name) || 0) + edge.size);
    }
  }

  const streak = computeStreaks(days);
  streak.totalContributions = u.contributionsCollection.contributionCalendar.totalContributions || streak.totalContributions;

  const commits =
    u.contributionsCollection.totalCommitContributions +
    (u.contributionsCollection.restrictedContributionsCount || 0);

  return {
    username,
    fetchedAt: new Date().toISOString(),
    source: 'graphql',
    isSample: false,
    profile: {
      followers: u.followers.totalCount,
      repos: u.repositories.totalCount,
      stars: totalStars,
      commits,
      prs: u.contributionsCollection.totalPullRequestContributions,
      issues: u.contributionsCollection.totalIssueContributions,
    },
    languages: Object.fromEntries([...langMap.entries()].sort((a, b) => b[1] - a[1])),
    calendar: days,
    streak,
    repos: repoDetails,
  };
}

async function fetchViaPublicRest(username, token) {
  const headers = buildHeaders(token);
  const user = await fetchJson(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers });
  const repos = await fetchJson(
    `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=updated`,
    { headers },
  );

  const ownRepos = repos.filter((r) => !r.fork);
  const langMap = new Map();
  let totalStars = 0;
  const repoDetails = {};

  for (const repo of ownRepos) {
    totalStars += repo.stargazers_count || 0;
    repoDetails[repo.name] = {
      name: repo.name,
      description: repo.description,
      url: repo.html_url,
      homepage: repo.homepage || null,
      stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      language: repo.language || null,
    };
    try {
      const langs = await fetchJson(repo.languages_url, { headers });
      for (const [lang, bytes] of Object.entries(langs)) {
        langMap.set(lang, (langMap.get(lang) || 0) + bytes);
      }
    } catch {
      if (repo.language) {
        langMap.set(repo.language, (langMap.get(repo.language) || 0) + (repo.size || 100));
      }
    }
  }

  let prsCount = 0;
  let issuesCount = 0;
  let commitsCount = 0;

  try {
    const prRes = await fetchJson(
      `https://api.github.com/search/issues?q=${encodeURIComponent(`author:${username} type:pr`)}&per_page=1`,
      { headers },
    );
    prsCount = prRes.total_count || 0;
  } catch {}

  try {
    const issueRes = await fetchJson(
      `https://api.github.com/search/issues?q=${encodeURIComponent(`author:${username} type:issue`)}&per_page=1`,
      { headers },
    );
    issuesCount = issueRes.total_count || 0;
  } catch {}

  try {
    const commitRes = await fetchJson(
      `https://api.github.com/search/commits?q=${encodeURIComponent(`author:${username}`)}&per_page=1`,
      { headers: buildHeaders(token, 'application/vnd.github.cloak-preview+json') },
    );
    commitsCount = commitRes.total_count || 0;
  } catch {}

  let days = [];
  let declaredTotal = null;
  try {
    const cal = await fetchPublicCalendar(username);
    days = cal.days;
    declaredTotal = cal.declaredTotal;
  } catch {}

  const streak = computeStreaks(days);
  if (declaredTotal !== null && declaredTotal > 0) {
    streak.totalContributions = declaredTotal;
  }

  // Prefer last-year commits / search commits (fallback cleanly)
  const commits = commitsCount > 0 ? commitsCount : streak.totalContributions;

  return {
    username,
    fetchedAt: new Date().toISOString(),
    source: 'public-rest',
    isSample: false,
    profile: {
      followers: user.followers || 0,
      repos: user.public_repos ?? ownRepos.length,
      stars: totalStars,
      commits,
      prs: prsCount,
      issues: issuesCount,
    },
    languages: Object.fromEntries([...langMap.entries()].sort((a, b) => b[1] - a[1])),
    calendar: days,
    streak,
    repos: repoDetails,
  };
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const username = config.username;
  const token = process.env.GITHUB_TOKEN || '';

  let data = null;
  if (token) {
    try {
      data = await fetchViaGraphQL(username, token);
      console.log(`Fetched live GitHub GraphQL data for @${username}`);
    } catch (err) {
      console.warn(`GraphQL fetch failed (${err.message}), falling back to REST...`);
    }
  }

  if (!data) {
    try {
      data = await fetchViaPublicRest(username, token);
      console.log(`Fetched public GitHub data for @${username} (${data.calendar.length} days, ${Object.keys(data.languages).length} languages)`);
    } catch (err) {
      console.warn(`Public GitHub fetch failed (${err.message}).`);
    }
  }

  if (!data) {
    try {
      const existing = await fs.readFile(DATA_PATH, 'utf8');
      console.log('Keeping existing profile/data.json (offline/rate-limited).');
      if (existing) return;
    } catch {}

    // Last-resort empty sample fallback so renderer never crashes
    data = {
      username,
      fetchedAt: new Date().toISOString(),
      source: 'sample',
      isSample: true,
      profile: { followers: 0, repos: 4, stars: 0, commits: 120, prs: 2, issues: 1 },
      languages: { JavaScript: 55, HTML: 25, Python: 12, CSS: 8 },
      calendar: [],
      streak: computeStreaks([]),
      repos: {},
    };
    console.log('Wrote sample profile/data.json (network unavailable).');
  }

  await fs.writeFile(DATA_PATH, JSON.stringify(data, null, 2), 'utf8');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
