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
    return { total: 0, current: 0, longest: 0, currentRange: [null, null], longestRange: [null, null] };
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

function renderContributionsSvg(calendar, summary) {
  const width = 984;
  const height = 244;
  const weeks = calendar.weeks;
  const gridX = 56;
  const gridY = 86;
  const cell = 13;
  const rightEdge = width - 26;
  const pitch = weeks.length > 1 ? (rightEdge - gridX - cell) / (weeks.length - 1) : 0;

  const monthCandidates = [];
  const firstDay = weeks[0]?.contributionDays?.[0];
  if (firstDay) {
    monthCandidates.push({ week: 0, label: MONTHS[Number(firstDay.date.slice(5, 7)) - 1] });
  }
  weeks.forEach((week, weekIndex) => {
    for (const day of week.contributionDays) {
      if (!day.date.endsWith("-01")) continue;
      const label = MONTHS[Number(day.date.slice(5, 7)) - 1];
      const previous = monthCandidates[monthCandidates.length - 1];
      if (previous && previous.label === label) continue;
      monthCandidates.push({ week: weekIndex, label });
    }
  });
  // Keep roughly three weeks between labels. The first partial month yields
  // to the next month when both would collide (for example a late-December start).
  const monthLabels = [];
  monthCandidates.forEach((candidate, index) => {
    const next = monthCandidates[index + 1];
    if (index === 0 && next && next.week - candidate.week < 3) return;
    const previous = monthLabels[monthLabels.length - 1];
    if (previous && candidate.week - previous.week < 3) return;
    monthLabels.push(candidate);
  });

  const monthMarkup = monthLabels
    .map(({ week, label }) => {
      const x = gridX + week * pitch;
      return `  <text x="${x.toFixed(1)}" y="${gridY - 14}" font-family="${FONT_SANS}" font-size="11" fill="${C.dim}">${label}</text>`;
    })
    .join("\n");

  const dayLabels = [
    { weekday: 1, label: "Mon" },
    { weekday: 3, label: "Wed" },
    { weekday: 5, label: "Fri" },
  ]
    .map(({ weekday, label }) => {
      const y = gridY + weekday * pitch + cell - 2;
      return `  <text x="${gridX - 10}" y="${y.toFixed(1)}" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.dim}">${label}</text>`;
    })
    .join("\n");

  const cellMarkup = [];
  weeks.forEach((week, weekIndex) => {
    for (const day of week.contributionDays) {
      const weekday = Number.isInteger(day.weekday) ? day.weekday : new Date(`${day.date}T00:00:00Z`).getUTCDay();
      const x = gridX + weekIndex * pitch;
      const y = gridY + weekday * pitch;
      const count = day.contributionCount || 0;
      const level = levelForCount(count);
      const title = `${formatDateLong(day.date)}: ${count} contribution${count === 1 ? "" : "s"}`;
      cellMarkup.push(
        `  <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="3" fill="${LEVEL_COLORS[level]}"><title>${escapeXml(title)}</title></rect>`
      );
    }
  });

  const legendY = 230;
  const swatchSize = 11;
  const swatchGap = 4;
  const swatchStart = rightEdge - 28 - 8 - (5 * swatchSize + 4 * swatchGap);
  const swatches = LEVEL_COLORS.map(
    (color, index) =>
      `<rect x="${(swatchStart + index * (swatchSize + swatchGap)).toFixed(1)}" y="${legendY - 10}" width="${swatchSize}" height="${swatchSize}" rx="2.5" fill="${color}"/>`
  ).join("");

  const summaryText = `${formatNumber(summary.total)} contribution${summary.total === 1 ? "" : "s"} in the last year`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="GitHub contribution activity for ${escapeXml(LOGIN)}">
  <defs>
    <linearGradient id="contrib-edge" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="55%" stop-color="#6366F1"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="contrib-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#22D3EE" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" fill="${C.bg}" stroke="${C.border}" stroke-width="1.5"/>
  <rect x="0" y="0" width="${width}" height="3" fill="url(#contrib-edge)" opacity="0.9"/>
  <circle cx="${width - 30}" cy="10" r="110" fill="url(#contrib-glow)" opacity="0.65"/>
  <text x="30" y="38" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="2" fill="${C.cyan}">CONTRIBUTION ACTIVITY</text>
  <text x="${rightEdge}" y="38" text-anchor="end" font-family="${FONT_SANS}" font-size="12" fill="${C.text}">${escapeXml(summaryText)}</text>
${monthMarkup}
${dayLabels}
${cellMarkup.join("\n")}
  <text x="30" y="${legendY}" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Updated daily via GitHub Actions</text>
  <text x="${(swatchStart - 8).toFixed(1)}" y="${legendY}" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">Less</text>
  ${swatches}
  <text x="${rightEdge}" y="${legendY}" text-anchor="end" font-family="${FONT_SANS}" font-size="10.5" fill="${C.muted}">More</text>
</svg>
`;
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
  const topLanguage = Object.entries(languageTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const summary = { ...summariseContributions(calendar), topLanguage };

  const files = {
    "github-stats.svg": renderStatsSvg(user, repos, summary),
    "top-langs.svg": renderTopLanguagesSvg(languageTotals),
    "streak.svg": renderStreakSvg(summary),
    "contributions.svg": renderContributionsSvg(calendar, summary),
  };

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
  const cacheBustersUpdated = changed ? await refreshCacheBusters(Object.keys(files)) : false;

  console.log(
    `Updated analytics for ${LOGIN}: ${repos.length} repos, ${summary.total} contributions, ` +
      `current streak ${summary.current}, longest streak ${summary.longest}, top language ${topLanguage}. ` +
      `Changed: ${changed ? "yes" : "no"}; cache busters updated: ${cacheBustersUpdated ? "yes" : "no"}.`
  );
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
