#!/usr/bin/env node
// Regenerates the self-hosted GitHub analytics SVGs used by the profile README.
// Runs daily in GitHub Actions. No npm dependencies; requires Node 20+ and a
// GITHUB_TOKEN (the automatic Actions token works).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const LOGIN = process.env.GITHUB_LOGIN || "manoj-kunwar";
const REPOSITORY = process.env.GITHUB_REPOSITORY || `${LOGIN}/${LOGIN}`;
const BRANCH = process.env.GITHUB_REF_NAME || "main";
const TOKEN = process.env.GITHUB_TOKEN || "";
const API = "https://api.github.com";
const OUT_DIR = path.resolve("assets");
const README_PATH = path.resolve("README.md");
const PORTFOLIO_URL = (process.env.PORTFOLIO_URL || "https://portfolio-three-ashen-84.vercel.app/").replace(/\/?$/, "/");
const PAGESPEED_STRATEGY = process.env.PAGESPEED_STRATEGY || "mobile";
const PAGESPEED_API_KEY = process.env.PAGESPEED_API_KEY || "";
const LIGHTHOUSE_REPORT = process.env.LIGHTHOUSE_REPORT || "";
const PAGESPEED_PATH = path.join(OUT_DIR, "pagespeed.json");
const UTC_OFFSET_MINUTES = Number.isFinite(Number(process.env.COMMIT_UTC_OFFSET_MINUTES))
  ? Number(process.env.COMMIT_UTC_OFFSET_MINUTES)
  : 330; // IST (UTC+05:30) — GitHub's REST API returns commit dates normalised to UTC.
const UTC_OFFSET_LABEL = process.env.COMMIT_TIMEZONE_LABEL || "IST";
const PAGESPEED_CATEGORIES = [
  { key: "performance", label: "Performance" },
  { key: "accessibility", label: "Accessibility" },
  { key: "best-practices", label: "Best Practices" },
  { key: "seo", label: "SEO" },
];

const FONT_SANS = "'Inter','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const FONT_MONO = "'JetBrains Mono','SF Mono',Menlo,Consolas,monospace";

const C = {
  bg: "#0D1117",
  panel: "#161B22",
  border: "#1E293B",
  cyan: "#22D3EE",
  indigo: "#6366F1",
  text: "#C9D1D9",
  bright: "#F8FAFC",
  muted: "#64748B",
  dim: "#8B949E",
};

const LEVEL_COLORS = ["#161B22", "#0E3A4A", "#155E75", "#0891B2", "#22D3EE"];
const DOT_COLORS = ["#22D3EE", "#6366F1", "#FBBF24", "#34D399", "#F472B6"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const LANG_COLORS = {
  JavaScript: "#F1E05A",
  TypeScript: "#3178C6",
  EJS: "#A91E50",
  HTML: "#E34C26",
  CSS: "#563D7C",
  SCSS: "#C6538C",
  Dockerfile: "#2496ED",
  Python: "#3572A5",
  Java: "#B07219",
  "C++": "#F34B7D",
  C: "#A8B9CC",
  "C#": "#178600",
  Shell: "#89E051",
  PHP: "#4F5D95",
  Go: "#00ADD8",
  Rust: "#DEA584",
  Ruby: "#701516",
  Kotlin: "#A97BFF",
  Swift: "#F05138",
  Vue: "#41B883",
  "Jupyter Notebook": "#DA5B0B",
  MDX: "#FCB32C",
  Other: "#64748B",
};
const FALLBACK_LANG_COLORS = ["#22D3EE", "#818CF8", "#34D399", "#FBBF24", "#F472B6", "#60A5FA"];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDateShort(iso, withYear = false) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}${withYear ? `, ${year}` : ""}`;
}

function formatDateLong(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

function formatRange(startIso, endIso, emptyLabel) {
  if (!startIso || !endIso) return emptyLabel;
  if (startIso === endIso) return formatDateShort(startIso, false);
  const sameYear = startIso.slice(0, 4) === endIso.slice(0, 4);
  return `${formatDateShort(startIso, !sameYear)} - ${formatDateShort(endIso, !sameYear)}`;
}

function cardOpen(width, height, prefix, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}">
  <defs>
    <linearGradient id="${prefix}-edge" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="55%" stop-color="#6366F1"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${prefix}-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" fill="${C.bg}" stroke="${C.border}" stroke-width="1.5"/>
  <rect x="0" y="0" width="${width}" height="3" fill="url(#${prefix}-edge)" opacity="0.9"/>
  <circle cx="${width - 40}" cy="6" r="90" fill="url(#${prefix}-glow)" opacity="0.55"/>`;
}

async function githubApi(pathname) {
  const response = await fetch(`${API}${pathname}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": `${LOGIN}-profile-analytics`,
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${pathname} returned ${response.status}`);
  }
  return response.json();
}

async function githubGraphql(query, variables) {
  const response = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": `${LOGIN}-profile-analytics`,
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    throw new Error(`GitHub GraphQL returned ${response.status}`);
  }
  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new Error(`GitHub GraphQL error: ${payload.errors[0].message}`);
  }
  return payload.data;
}

async function fetchContributionCalendar() {
  const data = await githubGraphql(
    `query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                weekday
              }
            }
          }
        }
      }
    }`,
    { login: LOGIN }
  );
  const calendar = data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar || !Array.isArray(calendar.weeks)) {
    throw new Error("Contribution calendar was missing from the GraphQL response.");
  }
  return calendar;
}

async function fetchOwnedRepos() {
  const repos = [];
  for (let page = 1; page <= 5; page += 1) {
    const batch = await githubApi(`/users/${LOGIN}/repos?per_page=100&type=owner&sort=updated&page=${page}`);
    repos.push(...batch.filter((repo) => repo.owner?.login?.toLowerCase() === LOGIN.toLowerCase()));
    if (batch.length < 100) break;
  }
  return repos;
}

async function fetchLanguages(repos) {
  const totals = {};
  await Promise.all(
    repos
      .filter((repo) => !repo.fork)
      .map(async (repo) => {
        try {
          const languages = await githubApi(`/repos/${repo.full_name}/languages`);
          for (const [language, bytes] of Object.entries(languages)) {
            totals[language] = (totals[language] || 0) + bytes;
          }
        } catch (error) {
          console.warn(`Skipping languages for ${repo.name}: ${error.message}`);
        }
      })
  );
  return totals;
}

// Builds the "coding habits" dataset from the author's public commits over the
// last 12 months. GitHub's REST API returns commit dates normalised to UTC (the
// original +05:30 offset is lost), so dates are shifted into the author's local
// timezone before they are bucketed by hour and weekday.
async function fetchCommitHabits(repos) {
  const hours = Array(24).fill(0);
  const days = Array(7).fill(0);
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  let total = 0;
  const targets = repos.filter((repo) => !repo.fork && (repo.size || 0) > 0);

  await Promise.all(
    targets.map(async (repo) => {
      for (let page = 1; page <= 10; page += 1) {
        let batch;
        try {
          batch = await githubApi(
            `/repos/${repo.full_name}/commits?author=${encodeURIComponent(LOGIN)}&since=${since}&per_page=100&page=${page}`
          );
        } catch (error) {
          console.warn(`Skipping commits for ${repo.name}: ${error.message}`);
          return;
        }
        if (!Array.isArray(batch) || batch.length === 0) break;
        for (const item of batch) {
          const date = item?.commit?.author?.date || item?.commit?.committer?.date;
          if (!date) continue;
          const utc = new Date(date);
          if (Number.isNaN(utc.getTime())) continue;
          const local = new Date(utc.getTime() + UTC_OFFSET_MINUTES * 60000);
          hours[local.getUTCHours()] += 1;
          days[local.getUTCDay()] += 1;
          total += 1;
        }
        if (batch.length < 100) break;
      }
    })
  );

  return { hours, days, total, since };
}

function levelForCount(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function summariseContributions(calendar) {
  const days = calendar.weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day && day.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) {
    return { total: 0, current: 0, longest: 0, currentRange: [null, null], longestRange: [null, null], daysCount: 0 };
  }

  const today = new Date().toISOString().slice(0, 10);
  const completed = days.filter((day) => day.date <= today);
  const total = completed.reduce((sum, day) => sum + day.contributionCount, 0);

  let cursor = completed.length - 1;
  if (cursor >= 0 && completed[cursor].date === today && completed[cursor].contributionCount === 0) {
    cursor -= 1;
  }
  let current = 0;
  let currentEnd = cursor >= 0 && completed[cursor].contributionCount > 0 ? completed[cursor].date : null;
  while (cursor >= 0 && completed[cursor].contributionCount > 0) {
    current += 1;
    cursor -= 1;
  }
  const currentStart = current > 0 ? completed[cursor + 1].date : null;

  let longest = 0;
  let run = 0;
  let runStart = null;
  let longestStart = null;
  let longestEnd = null;
  for (const day of completed) {
    if (day.contributionCount > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      if (run > longest) {
        longest = run;
        longestStart = runStart;
        longestEnd = day.date;
      }
    } else {
      run = 0;
      runStart = null;
    }
  }

  return {
    total,
    current,
    longest,
    currentRange: [currentStart, currentEnd],
    longestRange: [longestStart, longestEnd],
    daysCount: completed.length,
  };
}

function renderStatsSvg(user, repos, summary) {
  const width = 467;
  const height = 195;
  const stars = repos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
  const rows = [
    { label: "Public repositories", value: formatNumber(repos.length) },
    { label: "Contributions (last year)", value: formatNumber(summary.total) },
    { label: "Stars earned", value: formatNumber(stars) },
    { label: "Followers", value: formatNumber(user.followers || 0) },
    { label: "Top language", value: summary.topLanguage || "—" },
  ];

  const rowsMarkup = rows
    .map((row, index) => {
      const y = 70 + index * 23.5;
      return `  <circle cx="28" cy="${y - 4}" r="3.5" fill="${DOT_COLORS[index % DOT_COLORS.length]}"/>
  <text x="42" y="${y}" font-family="${FONT_SANS}" font-size="12.5" fill="${C.text}">${escapeXml(row.label)}</text>
  <text x="${width - 26}" y="${y}" text-anchor="end" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${C.bright}">${escapeXml(row.value)}</text>`;
    })
    .join("\n");

  return `${cardOpen(width, height, "stats", `${LOGIN}'s GitHub stats`)}
  <text x="24" y="36" font-family="${FONT_SANS}" font-size="16" font-weight="700" fill="${C.cyan}">${escapeXml(user.name || LOGIN)}'s GitHub Stats</text>
  <line x1="24" y1="48" x2="${width - 24}" y2="48" stroke="${C.border}" stroke-width="1"/>
${rowsMarkup}
</svg>
`;
}

function renderTopLanguagesSvg(languageTotals) {
  const width = 330;
  const height = 195;
  const entries = Object.entries(languageTotals).sort((a, b) => b[1] - a[1]);
  const totalBytes = entries.reduce((sum, [, bytes]) => sum + bytes, 0) || 1;

  let display = entries.slice(0, 6).map(([name, bytes]) => ({ name, bytes }));
  if (entries.length > 6) {
    const restBytes = entries.slice(6).reduce((sum, [, bytes]) => sum + bytes, 0);
    display = [...display.slice(0, 5), { name: "Other", bytes: restBytes }];
  }
  const usedFallback = new Set();
  display = display.map((item) => {
    let color = LANG_COLORS[item.name];
    if (!color) {
      color = FALLBACK_LANG_COLORS.find((candidate) => !usedFallback.has(candidate)) || C.cyan;
      usedFallback.add(color);
    }
    return { ...item, color, percent: (item.bytes / totalBytes) * 100 };
  });

  const barX = 24;
  const barY = 50;
  const barWidth = width - 48;
  const barHeight = 8;
  let offset = 0;
  const segments = display
    .map((item) => {
      const segmentWidth = (item.bytes / totalBytes) * barWidth;
      const markup = `<rect x="${(barX + offset).toFixed(2)}" y="${barY}" width="${Math.max(segmentWidth, 0.4).toFixed(2)}" height="${barHeight}" fill="${item.color}"/>`;
      offset += segmentWidth;
      return markup;
    })
    .join("");

  const rowsMarkup = display
    .map((item, index) => {
      const y = 86 + index * 18.2;
      const name = item.name.length > 16 ? `${item.name.slice(0, 15)}…` : item.name;
      return `  <circle cx="29" cy="${(y - 4).toFixed(1)}" r="3.5" fill="${item.color}"/>
  <text x="40" y="${y.toFixed(1)}" font-family="${FONT_SANS}" font-size="12" fill="${C.text}">${escapeXml(name)}</text>
  <text x="${width - 24}" y="${y.toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${C.bright}">${item.percent.toFixed(2)}%</text>`;
    })
    .join("\n");

  return `${cardOpen(width, height, "langs", `Top languages for ${LOGIN}`)}
  <text x="24" y="36" font-family="${FONT_SANS}" font-size="16" font-weight="700" fill="${C.cyan}">Top Languages</text>
  <clipPath id="langs-bar"><rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="4"/></clipPath>
  <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="4" fill="${C.panel}"/>
  <g clip-path="url(#langs-bar)">${segments}</g>
${rowsMarkup}
</svg>
`;
}

function renderStreakSvg(summary) {
  const width = 495;
  const height = 195;
  const centerX = width / 2;
  const ringY = 90;
  const ringR = 33;
  const circumference = 2 * Math.PI * ringR;
  const ratio = summary.longest > 0 ? Math.min(1, summary.current / summary.longest) : 0;
  const arcLength = circumference * ratio;
  const currentRange = formatRange(summary.currentRange[0], summary.currentRange[1], "No active streak");
  const longestRange = formatRange(summary.longestRange[0], summary.longestRange[1], "No contributions yet");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Contribution streak for ${escapeXml(LOGIN)}">
  <defs>
    <linearGradient id="streak-edge" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="55%" stop-color="#6366F1"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="streak-ring" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="100%" stop-color="#6366F1"/>
    </linearGradient>
    <radialGradient id="streak-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#6366F1" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#6366F1" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" fill="${C.bg}" stroke="${C.border}" stroke-width="1.5"/>
  <rect x="0" y="0" width="${width}" height="3" fill="url(#streak-edge)" opacity="0.9"/>
  <circle cx="${centerX}" cy="${ringY}" r="95" fill="url(#streak-glow)" opacity="0.6"/>
  <line x1="165" y1="34" x2="165" y2="162" stroke="${C.border}" stroke-width="1"/>
  <line x1="330" y1="34" x2="330" y2="162" stroke="${C.border}" stroke-width="1"/>

  <text x="86" y="104" text-anchor="middle" font-family="${FONT_SANS}" font-size="34" font-weight="800" fill="${C.bright}">${formatNumber(summary.total)}</text>
  <text x="86" y="133" text-anchor="middle" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="${C.text}">Total Contributions</text>
  <text x="86" y="153" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Last 365 days</text>

  <circle cx="${centerX}" cy="${ringY}" r="${ringR}" fill="none" stroke="${C.border}" stroke-width="6"/>
  ${
    arcLength > 0
      ? `<circle cx="${centerX}" cy="${ringY}" r="${ringR}" fill="none" stroke="url(#streak-ring)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${arcLength.toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 ${centerX} ${ringY})"/>`
      : ""
  }
  <path d="M${centerX} 35c3.8 5.6 8.4 8.6 8.4 13.6a8.4 8.4 0 0 1-16.8 0c0-3.2 1.6-5.8 4.2-8.2.5 2.6 1.8 4.2 3.8 5.2-.8-3.6-.6-7.2.4-10.6z" fill="url(#streak-ring)"/>
  <text x="${centerX}" y="99" text-anchor="middle" font-family="${FONT_SANS}" font-size="30" font-weight="800" fill="${C.bright}">${formatNumber(summary.current)}</text>
  <text x="${centerX}" y="146" text-anchor="middle" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${C.cyan}">Current Streak</text>
  <text x="${centerX}" y="164" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">${escapeXml(currentRange)}</text>

  <text x="409" y="104" text-anchor="middle" font-family="${FONT_SANS}" font-size="34" font-weight="800" fill="${C.bright}">${formatNumber(summary.longest)}</text>
  <text x="409" y="133" text-anchor="middle" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="${C.text}">Longest Streak</text>
  <text x="409" y="153" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">${escapeXml(longestRange)}</text>
</svg>
`;
}

function renderHabitsSvg(habits, languageTotals) {
  const width = 984;
  const height = 470;
  const left = 30;
  const right = width - 30;
  const contentWidth = right - left;
  const hours = habits.hours;
  const days = habits.days;
  const maxHour = Math.max(1, ...hours);
  const peakHour = hours.indexOf(Math.max(...hours));
  const hourSlot = contentWidth / 24;
  const hourBar = 20;
  const hourBase = 244;
  const hourMaxH = 132;

  const gridLines = [0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = hourBase - hourMaxH * ratio;
      return `  <line x1="${left}" y1="${y.toFixed(1)}" x2="${right}" y2="${y.toFixed(1)}" stroke="${C.border}" stroke-width="1" stroke-dasharray="3 5" opacity="0.55"/>`;
    })
    .join("\n");

  const hourBars = hours
    .map((count, hour) => {
      const cx = left + hour * hourSlot + hourSlot / 2;
      const barH = count > 0 ? Math.max(7, (count / maxHour) * hourMaxH) : 0;
      const x = cx - hourBar / 2;
      const isPeak = hour === peakHour && count > 0;
      const labelFill = isPeak ? C.cyan : C.dim;
      const labelWeight = isPeak ? ' font-weight="700"' : "";
      const pieces = [];
      if (barH > 0) {
        pieces.push(
          `  <rect x="${x.toFixed(1)}" y="${(hourBase - barH).toFixed(1)}" width="${hourBar}" height="${barH.toFixed(1)}" rx="${Math.min(6, barH / 2).toFixed(1)}" fill="url(#habits-bar)"${isPeak ? "" : ' opacity="0.86"'}/>`
        );
        pieces.push(
          `  <text x="${cx.toFixed(1)}" y="${(hourBase - barH - 7).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="${isPeak ? C.cyan : C.text}">${count}</text>`
        );
      }
      pieces.push(
        `  <text x="${cx.toFixed(1)}" y="${hourBase + 19}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${labelFill}"${labelWeight}>${String(hour).padStart(2, "0")}</text>`
      );
      return pieces.join("\n");
    })
    .join("\n");

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayLeft = left;
  const dayPanelWidth = 398;
  const maxDay = Math.max(1, ...days);
  const peakDay = days.indexOf(Math.max(...days));
  const daySlot = dayPanelWidth / 7;
  const dayBar = 26;
  const dayBase = 428;
  const dayMaxH = 98;
  const dayBars = days
    .map((count, day) => {
      const cx = dayLeft + day * daySlot + daySlot / 2;
      const barH = count > 0 ? Math.max(7, (count / maxDay) * dayMaxH) : 0;
      const x = cx - dayBar / 2;
      const isPeak = day === peakDay && count > 0;
      const pieces = [];
      if (barH > 0) {
        pieces.push(
          `  <rect x="${x.toFixed(1)}" y="${(dayBase - barH).toFixed(1)}" width="${dayBar}" height="${barH.toFixed(1)}" rx="${Math.min(6, barH / 2).toFixed(1)}" fill="url(#habits-bar-day)"${isPeak ? "" : ' opacity="0.86"'}/>`
        );
        pieces.push(
          `  <text x="${cx.toFixed(1)}" y="${(dayBase - barH - 7).toFixed(1)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" fill="${isPeak ? C.cyan : C.text}">${count}</text>`
        );
      }
      pieces.push(
        `  <text x="${cx.toFixed(1)}" y="${dayBase + 20}" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" fill="${isPeak ? C.cyan : C.dim}"${isPeak ? ' font-weight="700"' : ""}>${dayNames[day]}</text>`
      );
      return pieces.join("\n");
    })
    .join("\n");

  const langEntries = Object.entries(languageTotals).sort((a, b) => b[1] - a[1]);
  const langTotal = langEntries.reduce((sum, [, bytes]) => sum + bytes, 0) || 1;
  let langDisplay = langEntries.slice(0, 5).map(([name, bytes]) => ({ name, bytes }));
  if (langEntries.length > 5) {
    const rest = langEntries.slice(4).reduce((sum, [, bytes]) => sum + bytes, 0);
    langDisplay = [...langDisplay.slice(0, 4), { name: "Other", bytes: rest }];
  }
  const langLeft = 468;
  const langTrackX = 592;
  const langTrackWidth = right - 68 - langTrackX;
  const langRows = langDisplay
    .map((entry, index) => {
      const rowY = 332 + index * 25;
      const percent = (entry.bytes / langTotal) * 100;
      const barWidth = Math.max((entry.bytes / langTotal) * langTrackWidth, percent > 0 ? 4 : 0);
      const color = entry.name === "Other" ? C.muted : LANG_COLORS[entry.name] || FALLBACK_LANG_COLORS[index % FALLBACK_LANG_COLORS.length];
      const label = entry.name.length > 14 ? `${entry.name.slice(0, 13)}…` : entry.name;
      const percentLabel = percent > 0 && percent < 1 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
      return [
        `  <text x="${langLeft}" y="${rowY + 4}" font-family="${FONT_SANS}" font-size="12" fill="${C.text}">${escapeXml(label)}</text>`,
        `  <rect x="${langTrackX}" y="${rowY - 5}" width="${langTrackWidth}" height="10" rx="5" fill="${C.panel}"/>`,
        barWidth > 0
          ? `  <rect x="${langTrackX}" y="${rowY - 5}" width="${barWidth.toFixed(1)}" height="10" rx="5" fill="${color}"/>`
          : "",
        `  <text x="${right}" y="${rowY + 4}" text-anchor="end" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="${C.bright}">${percentLabel}</text>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const emptyHours =
    habits.total === 0
      ? `  <text x="${width / 2}" y="${hourBase - 55}" text-anchor="middle" font-family="${FONT_SANS}" font-size="12.5" fill="${C.muted}">No public commits found in the last 12 months yet.</text>`
      : "";

  return `${cardOpen(width, height, "habits", `Coding habits and recent activity for ${LOGIN}`)}
  <defs>
    <linearGradient id="habits-bar" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#6366F1"/>
      <stop offset="100%" stop-color="#22D3EE"/>
    </linearGradient>
    <linearGradient id="habits-bar-day" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#0E7490"/>
      <stop offset="100%" stop-color="#67E8F9"/>
    </linearGradient>
  </defs>
  <path d="M36 20l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8 1.8-5z" fill="${C.cyan}"/>
  <text x="52" y="37" font-family="${FONT_SANS}" font-size="17" font-weight="700" fill="${C.cyan}">Coding habits and recent activity</text>
  <text x="${right}" y="37" text-anchor="end" font-family="${FONT_SANS}" font-size="11.5" fill="${C.dim}">${formatNumber(habits.total)} public commits · last 12 months</text>
  <line x1="${left}" y1="51" x2="${right}" y2="51" stroke="${C.border}" stroke-width="1"/>

  <text x="${left}" y="83" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${C.bright}">Commit activity per time of day</text>
  <text x="${right}" y="83" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Local commit time (${escapeXml(UTC_OFFSET_LABEL)}, 24h)</text>
${gridLines}
  <line x1="${left}" y1="${hourBase}" x2="${right}" y2="${hourBase}" stroke="${C.border}" stroke-width="1.2"/>
${hourBars}
${emptyHours}

  <text x="${dayLeft}" y="302" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${C.bright}">Commit activity per day</text>
  <line x1="${dayLeft}" y1="${dayBase}" x2="${dayLeft + dayPanelWidth}" y2="${dayBase}" stroke="${C.border}" stroke-width="1.2"/>
${dayBars}

  <line x1="448" y1="292" x2="448" y2="446" stroke="${C.border}" stroke-width="1"/>
  <text x="${langLeft}" y="302" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${C.bright}">Language activity</text>
  <text x="${right}" y="302" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Share of code across public repositories</text>
${langRows}
</svg>
`;
}

function pageSpeedColor(score) {
  if (score >= 90) return "#34D399";
  if (score >= 50) return "#FBBF24";
  return "#F87171";
}

function renderPageSpeedSvg(data) {
  const width = 984;
  const height = 196;
  const left = 30;
  const right = width - 30;
  const scores = data.scores || {};
  let displayUrl = PORTFOLIO_URL;
  try {
    const parsed = new URL(data.requestedUrl || data.url || PORTFOLIO_URL);
    displayUrl = `${parsed.host}${parsed.pathname !== "/" ? parsed.pathname : ""}`;
  } catch {
    displayUrl = (data.requestedUrl || data.url || PORTFOLIO_URL).replace(/^https?:\/\//, "").replace(/\/$/, "");
  }
  const strategyLabel = (data.strategy || PAGESPEED_STRATEGY).toLowerCase() === "desktop" ? "Desktop" : "Mobile";
  const checked = typeof data.checkedAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(data.checkedAt)
    ? ` · Updated ${formatDateShort(data.checkedAt.slice(0, 10), true)}`
    : "";
  const ringY = 110;
  const ringR = 28;
  const ringC = 2 * Math.PI * ringR;
  const slot = (right - left) / PAGESPEED_CATEGORIES.length;

  const gauges = PAGESPEED_CATEGORIES.map((category, index) => {
    const cx = left + slot * (index + 0.5);
    const raw = Number(scores[category.key]);
    const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
    const color = pageSpeedColor(score);
    const arc = (score / 100) * ringC;
    return [
      `  <circle cx="${cx.toFixed(1)}" cy="${ringY}" r="${ringR}" fill="none" stroke="${C.border}" stroke-width="6"/>`,
      arc > 0
        ? `  <circle cx="${cx.toFixed(1)}" cy="${ringY}" r="${ringR}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${arc.toFixed(2)} ${ringC.toFixed(2)}" transform="rotate(-90 ${cx.toFixed(1)} ${ringY})"/>`
        : "",
      `  <text x="${cx.toFixed(1)}" y="${ringY + 8}" text-anchor="middle" font-family="${FONT_SANS}" font-size="23" font-weight="800" fill="${color}">${score}</text>`,
      `  <text x="${cx.toFixed(1)}" y="${ringY + 52}" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="600" fill="${C.text}">${escapeXml(category.label)}</text>`,
    ]
      .filter(Boolean)
      .join("\n");
  }).join("\n");

  return `${cardOpen(width, height, "pagespeed", `PageSpeed Insights for ${displayUrl}`)}
  <path d="M37 20l-8 12.5h5.6L33.8 40l8.6-12.8h-5.8L37 20z" fill="#FBBF24"/>
  <text x="52" y="37" font-family="${FONT_SANS}" font-size="17" font-weight="700" fill="${C.cyan}">PageSpeed Insights</text>
  <text x="${right}" y="36" text-anchor="end" font-family="${FONT_MONO}" font-size="12.5" fill="${C.text}">${escapeXml(displayUrl)}</text>
  <line x1="${left}" y1="52" x2="${right}" y2="52" stroke="${C.border}" stroke-width="1"/>
${gauges}
  <text x="${right}" y="${height - 12}" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">${data.source === "lighthouse" ? `Lighthouse audit · ${strategyLabel}` : `Google PageSpeed Insights · ${strategyLabel} Lighthouse`}${checked}</text>
</svg>
`;
}

const ISO_TOP = ["#141B24", "#0E4429", "#006D32", "#26A641", "#39D353"];
const ISO_LEFT = ["#141B24", "#0A2F1D", "#004A22", "#1A6E2C", "#2EA043"];
const ISO_RIGHT = ["#141B24", "#0C3A23", "#00592A", "#218839", "#39D353"];

function renderContributionsSvg(calendar, summary) {
  const width = 984;
  const height = 492;
  const left = 30;
  const right = width - 30;
  const a = 10.6;
  const b = 5.6;
  const maxH = 48;
  const ox = left + 7 * a;
  const oy = 138;
  const weeks = Array.isArray(calendar.weeks) ? calendar.weeks : [];

  const cells = [];
  weeks.forEach((week, weekIndex) => {
    for (const day of week.contributionDays || []) {
      if (!day || !day.date) continue;
      const weekday = Number.isInteger(day.weekday)
        ? day.weekday
        : new Date(`${day.date}T00:00:00Z`).getUTCDay();
      const count = day.contributionCount || 0;
      cells.push({ w: weekIndex, d: weekday, count, level: levelForCount(count) });
    }
  });
  cells.sort((p, q) => p.w + p.d - (q.w + q.d) || p.w - q.w);

  const blocks = cells
    .map(({ w, d, count, level }) => {
      const cx = ox + (w - d) * a;
      const baseY = oy + (w + d) * b;
      const h = count <= 0 ? 0 : Math.min(maxH, 7 + Math.sqrt(count) * 10.5);
      const topY = baseY - h;
      const top = `${cx.toFixed(1)},${(topY - b).toFixed(1)} ${(cx + a).toFixed(1)},${topY.toFixed(1)} ${cx.toFixed(1)},${(topY + b).toFixed(1)} ${(cx - a).toFixed(1)},${topY.toFixed(1)}`;
      if (h === 0) {
        return `  <polygon points="${top}" fill="${ISO_TOP[0]}" stroke="#21262D" stroke-width="0.7" stroke-linejoin="round"/>`;
      }
      const leftFace = `${(cx - a).toFixed(1)},${topY.toFixed(1)} ${cx.toFixed(1)},${(topY + b).toFixed(1)} ${cx.toFixed(1)},${(baseY + b).toFixed(1)} ${(cx - a).toFixed(1)},${baseY.toFixed(1)}`;
      const rightFace = `${cx.toFixed(1)},${(topY + b).toFixed(1)} ${(cx + a).toFixed(1)},${topY.toFixed(1)} ${(cx + a).toFixed(1)},${baseY.toFixed(1)} ${cx.toFixed(1)},${(baseY + b).toFixed(1)}`;
      return `  <g><polygon points="${leftFace}" fill="${ISO_LEFT[level]}"/><polygon points="${rightFace}" fill="${ISO_RIGHT[level]}"/><polygon points="${top}" fill="${ISO_TOP[level]}" stroke="#0D1117" stroke-width="0.55" stroke-linejoin="round"/></g>`;
    })
    .join("\n");

  const avgPerDay = summary.total / Math.max(1, summary.daysCount || 365);
  const dividerX = 700;
  const panelX = 732;
  const rows = [
    {
      value: `${formatNumber(summary.current)} day${summary.current === 1 ? "" : "s"}`,
      label: "Current streak",
      color: "#34D399",
      icon: `<path d="M12 2c.8 3.2 4 5.2 4 9a4 4 0 1 1-8 0c0-1.6.8-3 1.8-4.2.4 1.4 1.2 2.3 2.2 2.8-.6-2.4-.7-5 0-7.6z" fill="#34D399"/>`,
    },
    {
      value: `~${avgPerDay.toFixed(2)} / day`,
      label: "Average contributions per day",
      color: C.cyan,
      icon: `<path d="M3 17l6-6 4 4 8-8M15 7h6v6" fill="none" stroke="${C.cyan}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    },
    {
      value: formatNumber(summary.total),
      label: "Contributions in the last year",
      color: C.indigo,
      icon: `<rect x="3" y="3" width="7" height="7" rx="1.5" fill="${C.indigo}"/><rect x="14" y="3" width="7" height="7" rx="1.5" fill="${C.indigo}" opacity="0.75"/><rect x="3" y="14" width="7" height="7" rx="1.5" fill="${C.indigo}" opacity="0.75"/><rect x="14" y="14" width="7" height="7" rx="1.5" fill="${C.indigo}" opacity="0.45"/>`,
    },
  ];
  const rowMarkup = rows
    .map((row, index) => {
      const top = 104 + index * 74;
      return `  <rect x="${panelX}" y="${top}" width="44" height="44" rx="11" fill="${C.panel}" stroke="${C.border}" stroke-width="1"/>
  <g transform="translate(${panelX + 10} ${top + 10})">${row.icon}</g>
  <text x="${panelX + 58}" y="${top + 20}" font-family="${FONT_SANS}" font-size="21" font-weight="800" fill="${C.bright}">${escapeXml(row.value)}</text>
  <text x="${panelX + 58}" y="${top + 38}" font-family="${FONT_SANS}" font-size="11.5" fill="${C.dim}">${escapeXml(row.label)}</text>`;
    })
    .join("\n");

  const legendY = 356;
  const legendSwatches = ISO_TOP.map(
    (color, index) =>
      `<rect x="${panelX + 36 + index * 16}" y="${legendY - 11}" width="12" height="12" rx="3" fill="${color}" stroke="${index === 0 ? "#30363D" : "none"}" stroke-width="${index === 0 ? 0.8 : 0}"/>`
  ).join("");

  return `${cardOpen(width, height, "contrib", `3D contributions calendar for ${LOGIN}`)}
  <rect x="31" y="23" width="18" height="17" rx="3" fill="none" stroke="${C.cyan}" stroke-width="1.8"/>
  <path d="M31 29h18M36 20v6M44 20v6" fill="none" stroke="${C.cyan}" stroke-width="1.8" stroke-linecap="round"/>
  <text x="56" y="38" font-family="${FONT_SANS}" font-size="17" font-weight="700" fill="${C.cyan}">Contributions calendar</text>
  <text x="${right}" y="38" text-anchor="end" font-family="${FONT_SANS}" font-size="12" fill="${C.text}">${formatNumber(summary.total)} contributions in the last year</text>
  <line x1="${left}" y1="54" x2="${right}" y2="54" stroke="${C.border}" stroke-width="1"/>

${blocks}

  <line x1="${dividerX}" y1="76" x2="${dividerX}" y2="${height - 34}" stroke="${C.border}" stroke-width="1"/>
  <text x="${panelX}" y="88" font-family="${FONT_MONO}" font-size="11" font-weight="700" letter-spacing="1.8" fill="${C.cyan}">ACTIVITY SUMMARY</text>
${rowMarkup}
  <text x="${panelX}" y="${legendY}" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Less</text>
  ${legendSwatches}
  <text x="${panelX + 36 + 5 * 16 + 2}" y="${legendY}" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">More</text>
  <text x="${panelX}" y="${legendY + 28}" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Daily contributions across the last 12 months</text>
</svg>
`;
}

async function readCachedPageSpeed() {
  try {
    const parsed = JSON.parse(await readFile(PAGESPEED_PATH, "utf8"));
    if (!parsed || typeof parsed !== "object" || !parsed.scores) return null;
    if (!PAGESPEED_CATEGORIES.every(({ key }) => Number.isFinite(Number(parsed.scores[key])))) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Reads the Lighthouse report produced by the workflow's audit step. This keeps
// the PageSpeed card genuinely live every day without needing a Google API key
// (the keyless PageSpeed Insights quota is shared and almost always exhausted).
async function readLighthouseReport() {
  if (!LIGHTHOUSE_REPORT) return null;
  try {
    const report = JSON.parse(await readFile(path.resolve(LIGHTHOUSE_REPORT), "utf8"));
    const categories = report?.categories;
    if (!categories) throw new Error("missing Lighthouse categories");
    const scores = {};
    for (const { key } of PAGESPEED_CATEGORIES) {
      const value = categories[key]?.score;
      if (typeof value !== "number") throw new Error(`missing ${key} score`);
      scores[key] = Math.round(value * 100);
    }
    const fetched = typeof report.fetchTime === "string" && !Number.isNaN(Date.parse(report.fetchTime))
      ? new Date(report.fetchTime).toISOString()
      : new Date().toISOString();
    const formFactor = report?.configSettings?.formFactor === "desktop" ? "desktop" : PAGESPEED_STRATEGY;
    return {
      requestedUrl: PORTFOLIO_URL,
      finalUrl: report.finalDisplayedUrl || report.finalUrl || PORTFOLIO_URL,
      strategy: formFactor,
      source: "lighthouse",
      scores,
      checkedAt: fetched,
    };
  } catch (error) {
    console.warn(`Lighthouse report skipped: ${error.message}`);
    return null;
  }
}

// PageSpeed Insights' keyless quota is shared and frequently exhausted, so a
// PAGESPEED_API_KEY secret is optional. When the live audit is unavailable the
// last verified run from assets/pagespeed.json is rendered instead.
async function fetchPageSpeed() {
  const params = new URLSearchParams({ url: PORTFOLIO_URL, strategy: PAGESPEED_STRATEGY });
  for (const { key } of PAGESPEED_CATEGORIES) params.append("category", key);
  if (PAGESPEED_API_KEY) params.set("key", PAGESPEED_API_KEY);
  try {
    const response = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`, {
      headers: { "User-Agent": `${LOGIN}-profile-pagespeed` },
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`PageSpeed API returned ${response.status}`);
    const payload = await response.json();
    const categories = payload?.lighthouseResult?.categories;
    if (!categories) throw new Error("PageSpeed response was missing Lighthouse categories.");
    const scores = {};
    for (const { key } of PAGESPEED_CATEGORIES) {
      const value = categories[key]?.score;
      if (typeof value !== "number") throw new Error(`PageSpeed response was missing the ${key} score`);
      scores[key] = Math.round(value * 100);
    }
    return {
      requestedUrl: PORTFOLIO_URL,
      finalUrl: payload?.lighthouseResult?.finalUrl || PORTFOLIO_URL,
      strategy: PAGESPEED_STRATEGY,
      source: "pagespeed",
      scores,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.warn(`PageSpeed refresh skipped: ${error.message}`);
    return null;
  }
}

// GitHub proxies README images through camo, which caches by URL and strips
// query strings from relative image paths. The cards are therefore referenced
// via raw.githubusercontent.com with a ?v= token; whenever a card changes the
// token is bumped so GitHub fetches a fresh copy under a new cache key.
async function refreshCacheBusters(names) {
  let readme;
  try {
    readme = await readFile(README_PATH, "utf8");
  } catch {
    return false;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  let next = readme;
  for (const name of names) {
    const pattern = new RegExp(
      `(?:https://raw\\.githubusercontent\\.com/[^/"\\s]+/[^/"\\s]+/[^/"\\s]+/)?assets/${name.replace(".", "\\.")}(?:\\?v=[^"\\s>]*)?`,
      "g"
    );
    next = next.replace(
      pattern,
      `https://raw.githubusercontent.com/${REPOSITORY}/${BRANCH}/assets/${name}?v=${stamp}`
    );
  }
  if (next === readme) return false;
  await writeFile(README_PATH, next, "utf8");
  return true;
}

async function main() {
  if (!TOKEN) {
    throw new Error("GITHUB_TOKEN is required to fetch GitHub analytics.");
  }

  const [user, repos, calendar] = await Promise.all([
    githubApi(`/users/${LOGIN}`),
    fetchOwnedRepos(),
    fetchContributionCalendar(),
  ]);
  const languageTotals = await fetchLanguages(repos);
  const habits = await fetchCommitHabits(repos);
  const cachedPageSpeed = await readCachedPageSpeed();
  // Prefer the official PageSpeed Insights API when a key secret is configured;
  // otherwise use the Lighthouse report produced by this workflow. The last
  // verified scores are kept only if both live sources are unavailable.
  const freshPageSpeed =
    (PAGESPEED_API_KEY ? await fetchPageSpeed() : null) ||
    (await readLighthouseReport()) ||
    (PAGESPEED_API_KEY ? null : await fetchPageSpeed());
  const pageSpeed = freshPageSpeed || cachedPageSpeed;
  const topLanguage = Object.entries(languageTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const summary = { ...summariseContributions(calendar), topLanguage };

  const files = {
    "github-stats.svg": renderStatsSvg(user, repos, summary),
    "top-langs.svg": renderTopLanguagesSvg(languageTotals),
    "streak.svg": renderStreakSvg(summary),
    "habits.svg": renderHabitsSvg(habits, languageTotals),
    "contributions.svg": renderContributionsSvg(calendar, summary),
  };
  if (pageSpeed) {
    files["pagespeed.svg"] = renderPageSpeedSvg(pageSpeed);
  } else {
    console.warn("No PageSpeed scores available yet; pagespeed.svg was left unchanged.");
  }

  await mkdir(OUT_DIR, { recursive: true });
  let changed = false;
  for (const [name, contents] of Object.entries(files)) {
    let previous = null;
    try {
      previous = await readFile(path.join(OUT_DIR, name), "utf8");
    } catch {
      previous = null;
    }
    if (previous !== contents) changed = true;
    await writeFile(path.join(OUT_DIR, name), contents, "utf8");
  }
  if (freshPageSpeed) {
    const serialized = `${JSON.stringify(freshPageSpeed, null, 2)}\n`;
    let previous = null;
    try {
      previous = await readFile(PAGESPEED_PATH, "utf8");
    } catch {
      previous = null;
    }
    if (previous !== serialized) changed = true;
    await writeFile(PAGESPEED_PATH, serialized, "utf8");
  }
  const cacheBustersUpdated = changed ? await refreshCacheBusters(Object.keys(files)) : false;

  console.log(
    `Updated analytics for ${LOGIN}: ${repos.length} repos, ${summary.total} contributions, ` +
      `current streak ${summary.current}, longest streak ${summary.longest}, top language ${topLanguage}, ` +
      `public commits ${habits.total}. ` +
      `Changed: ${changed ? "yes" : "no"}; cache busters updated: ${cacheBustersUpdated ? "yes" : "no"}.`
  );
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
