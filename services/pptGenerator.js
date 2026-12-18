"use strict";

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const PptxGenJS = require("pptxgenjs");
const JSZip = require("jszip");

const { geminiGenerate, extractJSON } = require("../config/geminiClient");
const { keyManager } = require("../config/geminiKeys");
const { getTheme, THEMES, GRID } = require("./pptThemes");

const PPT_DIR = path.join(__dirname, "..", "generated", "ppts");

const MIN_SLIDES = 5;
const MAX_SLIDES = 30;

const LANGUAGES = ["English", "Hindi", "Bilingual"];
const TYPES = ["Student", "Professional", "Educational", "Interview", "General"];

const LAYOUT_STYLES = ["AI Auto", "Professional", "Visual", "Academic"];
const TRANSITION_MODES = ["None", "Fade", "Push", "Wipe"];
const ANIMATION_MODES = ["None", "Fade", "Appear"];
const CHART_MODES = ["Auto", "Bar", "Line", "Pie", "None"];
const NARRATION_MODES = ["None", "Speaker Notes"];

const KNOWN_LAYOUTS = [
  "title",
  "section",
  "bullets",
  "twoColumn",
  "cards",
  "comparison",
  "timeline",
  "process",
  "stats",
  "quote",
  "imageText",
  "textImage",
  "fullImage",
  "flow",
  "grid",
  "problemSolution",
  "beforeAfter",
  "prosCons",
  "diagram",
  "chart",
  "table",
  "summary",
  "thanks"
];

const WIDTH = Number(GRID?.width) || 13.333;
const HEIGHT = Number(GRID?.height) || 7.5;

const MAX_TOPIC_LENGTH = 300;
const MAX_TEXT_LENGTH = 700;
const MAX_BULLETS = 6;
const MAX_CARDS = 4;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IMAGE_TIMEOUT = 10000;
const AI_TIMEOUT = 65000;

const FONT_EN = "Aptos";
const FONT_HI = "Nirmala UI";

const DEFAULT_COLORS = {
  background: "F7F8FC",
  foreground: "172033",
  primary: "3157D5",
  secondary: "64748B",
  accent: "14B8A6",
  surface: "FFFFFF",
  muted: "E8ECF5",
  border: "DCE2EE",
  success: "16A34A",
  warning: "D97706",
  danger: "DC2626"
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function cleanText(value, max = MAX_TEXT_LENGTH) {
  if (value === null || value === undefined) return "";

  return String(value)
    .replace(/\u0000/g, "")
    .replace(/\r/g, "")
    .trim()
    .slice(0, max);
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function clamp(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.max(min, Math.min(max, number));
}

function normalizeLanguage(value) {
  const language = cleanText(value, 30).toLowerCase();

  if (language.includes("hindi")) return "Hindi";
  if (language.includes("bilingual") || language.includes("both")) {
    return "Bilingual";
  }

  return "English";
}

function normalizeType(value) {
  const type = cleanText(value, 40).toLowerCase();

  const found = TYPES.find((item) => item.toLowerCase() === type);

  return found || "Professional";
}

function normalizeLayoutStyle(value) {
  const style = cleanText(value, 40).toLowerCase();

  if (style.includes("academic")) return "Academic";
  if (style.includes("visual")) return "Visual";
  if (style.includes("professional")) return "Professional";

  return "AI Auto";
}

function normalizeMode(value, allowed, fallback) {
  const normalized = cleanText(value, 40).toLowerCase();

  const found = allowed.find(
    (item) => item.toLowerCase() === normalized
  );

  return found || fallback;
}

function isSafeFileName(name) {
  if (typeof name !== "string") return false;

  if (!name || name.length > 180) return false;

  return /^[a-zA-Z0-9_-]+\.pptx$/.test(name);
}

function makeFileName(topic) {
  const slug = cleanText(topic, 80)
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 55)
    .toLowerCase();

  return `${slug || "presentation"}-${Date.now()}-${crypto
    .randomBytes(3)
    .toString("hex")}.pptx`;
}

function validatePPTOptions(options = {}) {
  const errors = [];

  const topic = cleanText(
    options.topic || options.title || options.subject,
    MAX_TOPIC_LENGTH
  );

  if (!topic) errors.push("Topic is required.");

  const slideCount = clamp(
    options.slideCount || options.slides,
    MIN_SLIDES,
    MAX_SLIDES,
    10
  );

  const language = normalizeLanguage(options.language);
  const type = normalizeType(options.type);
  const theme = cleanText(options.theme || "modern", 50);

  return {
    valid: errors.length === 0,
    errors,
    value: {
      ...options,
      topic,
      slideCount,
      language,
      type,
      theme,
      layoutStyle: normalizeLayoutStyle(options.layoutStyle),
      transitions: normalizeMode(
        options.transitions,
        TRANSITION_MODES,
        "None"
      ),
      animations: normalizeMode(
        options.animations,
        ANIMATION_MODES,
        "None"
      ),
      chartMode: normalizeMode(
        options.chartMode,
        CHART_MODES,
        "Auto"
      ),
      narration: normalizeMode(
        options.narration,
        NARRATION_MODES,
        "Speaker Notes"
      ),
      addImages: options.addImages !== false
    }
  };
}

function getPalette(themeName) {
  let theme = null;

  try {
    theme = getTheme(themeName);
  } catch (error) {
    theme = null;
  }

  const source = theme?.colors || theme?.palette || theme || {};

  const colors = {
    ...DEFAULT_COLORS,
    background: source.background || source.bg || DEFAULT_COLORS.background,
    foreground: source.foreground || source.text || DEFAULT_COLORS.foreground,
    primary: source.primary || DEFAULT_COLORS.primary,
    secondary: source.secondary || DEFAULT_COLORS.secondary,
    accent: source.accent || DEFAULT_COLORS.accent,
    surface: source.surface || source.card || DEFAULT_COLORS.surface,
    muted: source.muted || DEFAULT_COLORS.muted,
    border: source.border || DEFAULT_COLORS.border
  };

  Object.keys(colors).forEach((key) => {
    colors[key] = String(colors[key]).replace("#", "").toUpperCase();
  });

  return colors;
}

function getFont(language) {
  return language === "Hindi" ? FONT_HI : FONT_EN;
}

function getThemeFonts(themeName, language) {
  let theme = null;

  try {
    theme = getTheme(themeName);
  } catch {}

  const font = theme?.fontFace || theme?.font || FONT_EN;

  return {
    head: language === "Hindi" ? FONT_HI : font,
    body: getFont(language)
  };
}

function extractJSONSafe(raw) {
  if (!raw) return null;

  if (typeof raw === "object") return raw;

  try {
    return extractJSON(raw);
  } catch {}

  try {
    return JSON.parse(raw);
  } catch {}

  const firstObject = raw.indexOf("{");
  const lastObject = raw.lastIndexOf("}");

  if (firstObject >= 0 && lastObject > firstObject) {
    try {
      return JSON.parse(raw.slice(firstObject, lastObject + 1));
    } catch {}
  }

  const firstArray = raw.indexOf("[");
  const lastArray = raw.lastIndexOf("]");

  if (firstArray >= 0 && lastArray > firstArray) {
    try {
      return JSON.parse(raw.slice(firstArray, lastArray + 1));
    } catch {}
  }

  return null;
}

function extractSlides(payload) {
  if (Array.isArray(payload)) return payload;

  if (Array.isArray(payload?.slides)) return payload.slides;

  if (Array.isArray(payload?.presentation?.slides)) {
    return payload.presentation.slides;
  }

  return [];
}

function normalizeBullet(item) {
  if (typeof item === "string") {
    return {
      text: cleanText(item, 180),
      detail: ""
    };
  }

  return {
    text: cleanText(item?.text || item?.title || item?.label, 180),
    detail: cleanText(item?.detail || item?.description, 220)
  };
}

function normalizeCard(card) {
  return {
    title: cleanText(card?.title || card?.heading || card?.name, 90),
    description: cleanText(
      card?.description || card?.text || card?.detail,
      220
    ),
    icon: cleanText(card?.icon || "", 20),
    value: cleanText(card?.value || "", 40)
  };
}

function normalizeSlide(slide, index, total) {
  const layout = cleanText(
    slide?.layout || slide?.type || "bullets",
    40
  );

  const validLayout = KNOWN_LAYOUTS.includes(layout)
    ? layout
    : "bullets";

  const bullets = safeArray(slide?.bullets || slide?.points)
    .map(normalizeBullet)
    .filter((item) => item.text)
    .slice(0, MAX_BULLETS);

  const cards = safeArray(slide?.cards)
    .map(normalizeCard)
    .filter((item) => item.title || item.description)
    .slice(0, MAX_CARDS);

  return {
    title: cleanText(
      slide?.title || slide?.heading || `Slide ${index + 1}`,
      100
    ),
    subtitle: cleanText(slide?.subtitle || slide?.subheading, 180),
    layout: validLayout,
    bullets,
    body: cleanText(slide?.body || slide?.content || slide?.description, 800),
    leftTitle: cleanText(slide?.leftTitle || slide?.leftHeading, 80),
    rightTitle: cleanText(slide?.rightTitle || slide?.rightHeading, 80),
    leftContent: cleanText(slide?.leftContent || slide?.left, 500),
    rightContent: cleanText(slide?.rightContent || slide?.right, 500),
    cards,
    quote: cleanText(slide?.quote || slide?.quotation, 350),
    author: cleanText(slide?.author || slide?.attribution, 100),
    imagePrompt: cleanText(slide?.imagePrompt || slide?.imageDescription, 250),
    imageUrl: cleanText(slide?.imageUrl || slide?.image, 500),
    section: cleanText(slide?.section, 80),
    takeaway: cleanText(slide?.takeaway || slide?.keyTakeaway, 250),
    notes: cleanText(slide?.notes || slide?.speakerNotes, 1500),
    chartData: normalizeChartData(slide?.chartData || slide?.chart),
    table: normalizeTable(slide?.table),
    stats: safeArray(slide?.stats).slice(0, 4).map((item) => ({
      label: cleanText(item?.label || item?.title, 70),
      value: cleanText(item?.value || item?.number, 40),
      description: cleanText(item?.description || item?.detail, 120)
    })),
    steps: safeArray(slide?.steps || slide?.items).slice(0, 6).map((item) => ({
      title: cleanText(item?.title || item?.name, 80),
      description: cleanText(item?.description || item?.text, 180)
    })),
    timeline: safeArray(slide?.timeline || slide?.events)
      .slice(0, 6)
      .map((item) => ({
        date: cleanText(item?.date || item?.year, 30),
        title: cleanText(item?.title || item?.event, 90),
        description: cleanText(item?.description || item?.text, 150)
      })),
    before: cleanText(slide?.before, 400),
    after: cleanText(slide?.after, 400),
    pros: safeArray(slide?.pros).map((x) => cleanText(x, 150)).slice(0, 5),
    cons: safeArray(slide?.cons).map((x) => cleanText(x, 150)).slice(0, 5),
    problem: cleanText(slide?.problem, 350),
    solution: cleanText(slide?.solution, 350),
    conclusion: cleanText(slide?.conclusion, 350),
    source: cleanText(slide?.source || slide?.sources, 300),
    slideNumber: index + 1,
    totalSlides: total
  };
}

function normalizeChartData(chart) {
  if (!chart || typeof chart !== "object") return null;

  const labels = safeArray(chart.labels)
    .map((item) => cleanText(item, 50))
    .slice(0, 10);

  const values = safeArray(chart.values)
    .map((item) => Number(item))
    .slice(0, 10);

  if (!labels.length || labels.length !== values.length) return null;

  if (values.some((value) => !Number.isFinite(value))) return null;

  return {
    labels,
    values,
    title: cleanText(chart.title, 90),
    type: ["bar", "line", "pie"].includes(chart.type)
      ? chart.type
      : "bar"
  };
}

function normalizeTable(table) {
  if (!table || typeof table !== "object") return null;

  const headers = safeArray(table.headers)
    .map((item) => cleanText(item, 60))
    .slice(0, 5);

  const rows = safeArray(table.rows)
    .slice(0, 7)
    .map((row) =>
      safeArray(row)
        .slice(0, 5)
        .map((cell) => cleanText(cell, 100))
    );

  if (!headers.length || !rows.length) return null;

  return { headers, rows };
}

function buildPrompt(options, start, count) {
  const languageInstruction =
    options.language === "Hindi"
      ? "Write all visible slide content in natural, grammatically correct Hindi using Devanagari."
      : options.language === "Bilingual"
      ? "Write all visible content in English and Hindi. Keep English first, then Hindi on the next line. Keep both concise."
      : "Write all visible slide content in professional English.";

  const styleInstruction = {
    "AI Auto": "Choose the best layout for each slide based on its meaning.",
    Professional: "Use an executive business presentation style with concise insights.",
    Visual: "Prioritize visual storytelling, diagrams, cards, timelines and charts.",
    Academic: "Use a structured educational and research-oriented presentation style."
  }[options.layoutStyle];

  return `
You are an expert presentation strategist, instructional designer and PowerPoint content architect.

Create presentation content for:
TOPIC: ${options.topic}
AUDIENCE: ${options.type}
LANGUAGE: ${options.language}
STYLE: ${options.layoutStyle}
SLIDES: ${count}
SLIDE RANGE: ${start + 1} to ${start + count}

LANGUAGE:
${languageInstruction}

DESIGN:
${styleInstruction}

QUALITY RULES:
1. Every slide must add a new and useful idea.
2. Do not repeat the same points on different slides.
3. Use meaningful slide titles, not generic titles.
4. Avoid filler such as "Introduction", "Overview", "Key Points" unless genuinely useful.
5. Use short, clear, presentation-ready text.
6. Maximum 5-6 bullets per slide.
7. Use concrete examples, explanations and practical applications.
8. Do not invent statistics, dates, research findings or quotations.
9. If reliable numeric data is unavailable, do not create a chart.
10. Make the conclusion specific to the topic.
11. Add meaningful speaker notes for explaining the slide.
12. Create a strong opening and a memorable ending when applicable.
13. Vary layouts according to content.
14. Do not use the same layout for every slide.
15. Never include markdown or code fences.

VALID LAYOUTS:
${KNOWN_LAYOUTS.join(", ")}

OUTPUT JSON:
{
  "slides": [
    {
      "title": "Clear slide title",
      "subtitle": "Optional short subtitle",
      "layout": "bullets",
      "bullets": [
        {"text": "Main point", "detail": "Short explanation"}
      ],
      "body": "Optional paragraph",
      "leftTitle": "Left heading",
      "rightTitle": "Right heading",
      "leftContent": "Left content",
      "rightContent": "Right content",
      "cards": [
        {"title": "Card heading", "description": "Card detail", "value": ""}
      ],
      "quote": "",
      "author": "",
      "imagePrompt": "Visual description without text",
      "notes": "Detailed presenter explanation",
      "chartData": {
        "title": "Chart title",
        "type": "bar",
        "labels": ["A", "B"],
        "values": [10, 20]
      },
      "table": {
        "headers": ["Column A", "Column B"],
        "rows": [["Value A", "Value B"]]
      },
      "stats": [
        {"label": "Metric", "value": "Value", "description": "Meaning"}
      ],
      "steps": [
        {"title": "Step", "description": "Explanation"}
      ],
      "timeline": [
        {"date": "Year", "title": "Event", "description": "Detail"}
      ],
      "before": "",
      "after": "",
      "pros": [],
      "cons": [],
      "problem": "",
      "solution": "",
      "takeaway": ""
    }
  ]
}

Return valid JSON only.
`;
}

async function callAI(prompt) {
  if (typeof geminiGenerate !== "function") {
    throw new Error("geminiGenerate function is not available.");
  }

  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error("AI generation timed out.")), AI_TIMEOUT);
  });

  const generation = geminiGenerate(prompt);

  const result = await Promise.race([generation, timeout]);

  if (typeof result === "string") return result;

  if (result?.text) return result.text;

  if (result?.response?.text) {
    return result.response.text();
  }

  return JSON.stringify(result);
}

function fallbackSlides(options, count) {
  const slides = [];

  for (let i = 0; i < count; i++) {
    slides.push({
      title:
        i === 0
          ? options.topic
          : i === count - 1
          ? "Conclusion and Key Takeaways"
          : `${options.topic}: Part ${i + 1}`,
      layout: i === 0 ? "title" : i === count - 1 ? "summary" : "bullets",
      subtitle:
        i === 0
          ? "A structured presentation"
          : "",
      bullets: [],
      body:
        i === 0
          ? `A presentation about ${options.topic}.`
          : i === count - 1
          ? `Review the key ideas and practical lessons about ${options.topic}.`
          : `Explore the important concepts, examples and applications related to ${options.topic}.`,
      notes: `Discuss the main ideas related to ${options.topic}.`
    });
  }

  return slides;
}

async function generateSlideContent(options) {
  const allSlides = [];
  const chunkSize = 5;

  for (let start = 0; start < options.slideCount; start += chunkSize) {
    const count = Math.min(chunkSize, options.slideCount - start);

    const prompt = buildPrompt(options, start, count);

    const raw = await callAI(prompt);
    const parsed = extractJSONSafe(raw);
    const slides = extractSlides(parsed);

    if (!slides.length) {
      throw new Error("AI returned invalid slide content.");
    }

    allSlides.push(...slides);
  }

  if (allSlides.length < options.slideCount) {
    throw new Error(
      `AI returned ${allSlides.length} slides; ${options.slideCount} required.`
    );
  }

  return allSlides
    .slice(0, options.slideCount)
    .map((slide, index) =>
      normalizeSlide(slide, index, options.slideCount)
    );
}

function addBackground(slide, colors) {
  slide.background = { color: colors.background };

  slide.addShape("rect", {
    x: 0,
    y: 0,
    w: WIDTH,
    h: 0.09,
    line: { color: colors.primary, transparency: 100 },
    fill: { color: colors.primary }
  });
}

function addFooter(slide, slideData, colors, fonts) {
  slide.addShape("line", {
    x: 0.55,
    y: 7.08,
    w: 12.2,
    h: 0,
    line: { color: colors.border, width: 0.8 }
  });

  slide.addText(slideData.title || "", {
    x: 0.6,
    y: 7.13,
    w: 9.5,
    h: 0.2,
    fontFace: fonts.body,
    fontSize: 8,
    color: colors.secondary,
    margin: 0,
    breakLine: false
  });

  slide.addText(
    `${slideData.slideNumber} / ${slideData.totalSlides}`,
    {
      x: 11.8,
      y: 7.11,
      w: 0.9,
      h: 0.22,
      fontFace: fonts.body,
      fontSize: 8,
      color: colors.secondary,
      align: "right",
      margin: 0
    }
  );
}

function addTitle(slide, text, options = {}) {
  slide.addText(text || "", {
    x: options.x ?? 0.65,
    y: options.y ?? 0.55,
    w: options.w ?? 12,
    h: options.h ?? 0.8,
    fontFace: options.fontFace || FONT_EN,
    fontSize: options.fontSize || 28,
    bold: true,
    color: options.color || "172033",
    margin: 0,
    breakLine: false,
    valign: "mid",
    fit: "shrink"
  });
}

function addSubtitle(slide, text, colors, fonts, y = 1.42) {
  if (!text) return;

  slide.addText(text, {
    x: 0.7,
    y,
    w: 11.8,
    h: 0.45,
    fontFace: fonts.body,
    fontSize: 14,
    color: colors.secondary,
    margin: 0,
    breakLine: false,
    fit: "shrink"
  });
}

function addBulletList(slide, bullets, colors, fonts, x = 0.9, y = 1.75, w = 11.5) {
  const items = safeArray(bullets).filter((item) => item.text);

  if (!items.length) return;

  const gap = Math.min(0.86, 4.7 / items.length);

  items.forEach((item, index) => {
    const top = y + index * gap;

    slide.addShape("ellipse", {
      x,
      y: top + 0.09,
      w: 0.13,
      h: 0.13,
      line: { color: colors.accent, transparency: 100 },
      fill: { color: colors.accent }
    });

    slide.addText(item.text, {
      x: x + 0.3,
      y: top,
      w: w - 0.35,
      h: item.detail ? 0.32 : 0.48,
      fontFace: fonts.body,
      fontSize: 17,
      bold: true,
      color: colors.foreground,
      margin: 0,
      fit: "shrink",
      valign: "mid"
    });

    if (item.detail) {
      slide.addText(item.detail, {
        x: x + 0.3,
        y: top + 0.35,
        w: w - 0.45,
        h: 0.32,
        fontFace: fonts.body,
        fontSize: 11,
        color: colors.secondary,
        margin: 0,
        fit: "shrink"
      });
    }
  });
}

function addBody(slide, text, colors, fonts, options = {}) {
  if (!text) return;

  slide.addText(text, {
    x: options.x ?? 0.8,
    y: options.y ?? 1.8,
    w: options.w ?? 11.6,
    h: options.h ?? 4.7,
    fontFace: fonts.body,
    fontSize: options.fontSize ?? 18,
    color: colors.foreground,
    margin: 0.08,
    breakLine: false,
    valign: "top",
    paraSpaceAfterPt: 10,
    fit: "shrink"
  });
}

function addCard(slide, card, x, y, w, h, colors, fonts, index = 0) {
  const accentColors = [
    colors.primary,
    colors.accent,
    colors.secondary,
    colors.success
  ];

  const accent = accentColors[index % accentColors.length];

  slide.addShape("roundRect", {
    x,
    y,
    w,
    h,
    rectRadius: 0.12,
    line: { color: colors.border, width: 1 },
    fill: { color: colors.surface },
    radius: 0.12,
    shadow: {
      type: "outer",
      color: "000000",
      opacity: 0.08,
      blur: 2,
      angle: 45,
      distance: 1
    }
  });

  slide.addShape("rect", {
    x,
    y,
    w: 0.07,
    h,
    line: { color: accent, transparency: 100 },
    fill: { color: accent }
  });

  if (card.value) {
    slide.addText(card.value, {
      x: x + 0.25,
      y: y + 0.22,
      w: w - 0.45,
      h: 0.5,
      fontFace: fonts.head,
      fontSize: 25,
      bold: true,
      color: accent,
      margin: 0,
      fit: "shrink"
    });
  }

  slide.addText(card.title || "", {
    x: x + 0.25,
    y: y + (card.value ? 0.85 : 0.3),
    w: w - 0.45,
    h: 0.45,
    fontFace: fonts.head,
    fontSize: 16,
    bold: true,
    color: colors.foreground,
    margin: 0,
    fit: "shrink"
  });

  slide.addText(card.description || "", {
    x: x + 0.25,
    y: y + (card.value ? 1.35 : 0.85),
    w: w - 0.45,
    h: Math.max(0.35, h - (card.value ? 1.55 : 1.05)),
    fontFace: fonts.body,
    fontSize: 11,
    color: colors.secondary,
    margin: 0,
    valign: "top",
    fit: "shrink"
  });
}

function renderTitle(slide, data, colors, fonts) {
  slide.background = { color: colors.background };

  slide.addShape("rect", {
    x: 0,
    y: 0,
    w: 0.18,
    h: HEIGHT,
    line: { color: colors.primary, transparency: 100 },
    fill: { color: colors.primary }
  });

  slide.addShape("ellipse", {
    x: 9.4,
    y: -1.2,
    w: 5,
    h: 5,
    line: { color: colors.accent, transparency: 100 },
    fill: { color: colors.accent, transparency: 82 }
  });

  slide.addShape("ellipse", {
    x: 10.5,
    y: 3.9,
    w: 3.8,
    h: 3.8,
    line: { color: colors.primary, transparency: 100 },
    fill: { color: colors.primary, transparency: 88 }
  });

  slide.addText(data.title, {
    x: 0.95,
    y: 2.05,
    w: 10.7,
    h: 1.45,
    fontFace: fonts.head,
    fontSize: 34,
    bold: true,
    color: colors.foreground,
    margin: 0,
    breakLine: false,
    valign: "mid",
    fit: "shrink"
  });

  addSubtitle(slide, data.subtitle, colors, fonts, 3.7);

  slide.addShape("line", {
    x: 0.98,
    y: 4.5,
    w: 1.3,
    h: 0,
    line: { color: colors.accent, width: 4 }
  });

  if (data.body) {
    addBody(slide, data.body, colors, fonts, {
      x: 0.98,
      y: 4.85,
      w: 9.4,
      h: 1.1,
      fontSize: 15
    });
  }
}

function renderSection(slide, data, colors, fonts) {
  slide.background = { color: colors.primary };

  slide.addShape("ellipse", {
    x: 9.5,
    y: -1.4,
    w: 5.3,
    h: 5.3,
    line: { color: colors.accent, transparency: 100 },
    fill: { color: colors.accent, transparency: 55 }
  });

  slide.addText("SECTION", {
    x: 0.8,
    y: 2.1,
    w: 3,
    h: 0.3,
    fontFace: fonts.body,
    fontSize: 11,
    bold: true,
    charSpacing: 3,
    color: "FFFFFF",
    margin: 0
  });

  slide.addText(data.title, {
    x: 0.8,
    y: 2.6,
    w: 10.8,
    h: 1.1,
    fontFace: fonts.head,
    fontSize: 34,
    bold: true,
    color: "FFFFFF",
    margin: 0,
    fit: "shrink"
  });

  addSubtitle(slide, data.subtitle, {
    ...colors,
    secondary: "E5E7EB"
  }, fonts, 3.85);
}

function renderBullets(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });
  addSubtitle(slide, data.subtitle, colors, fonts);
  addBulletList(slide, data.bullets, colors, fonts);

  if (!data.bullets.length && data.body) {
    addBody(slide, data.body, colors, fonts);
  }
}

function renderTwoColumn(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });
  addSubtitle(slide, data.subtitle, colors, fonts);

  const top = 1.95;
  const height = 4.7;

  [
    {
      x: 0.7,
      title: data.leftTitle || "Key Point",
      content: data.leftContent || data.body
    },
    {
      x: 6.85,
      title: data.rightTitle || "Additional Insight",
      content: data.rightContent || ""
    }
  ].forEach((column, index) => {
    slide.addShape("roundRect", {
      x: column.x,
      y: top,
      w: 5.75,
      h: height,
      line: { color: colors.border, width: 1 },
      fill: { color: colors.surface }
    });

    slide.addShape("rect", {
      x: column.x,
      y: top,
      w: 5.75,
      h: 0.12,
      line: { color: index ? colors.accent : colors.primary, transparency: 100 },
      fill: { color: index ? colors.accent : colors.primary }
    });

    addTitle(slide, column.title, {
      x: column.x + 0.3,
      y: top + 0.35,
      w: 5.1,
      h: 0.55,
      fontSize: 18,
      color: colors.foreground
    });

    addBody(slide, column.content, colors, fonts, {
      x: column.x + 0.3,
      y: top + 1.1,
      w: 5.1,
      h: 3.25,
      fontSize: 14
    });
  });
}

function renderCards(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });
  addSubtitle(slide, data.subtitle, colors, fonts);

  const cards = data.cards.length
    ? data.cards
    : data.bullets.map((item) => ({
        title: item.text,
        description: item.detail
      }));

  const count = Math.max(1, Math.min(4, cards.length));
  const gap = 0.22;
  const cardWidth = (11.95 - gap * (count - 1)) / count;

  cards.slice(0, 4).forEach((card, index) => {
    addCard(
      slide,
      card,
      0.7 + index * (cardWidth + gap),
      2.1,
      cardWidth,
      3.8,
      colors,
      fonts,
      index
    );
  });
}

function renderComparison(slide, data, colors, fonts) {
  renderTwoColumn(
    slide,
    {
      ...data,
      leftTitle: data.leftTitle || "Option A",
      rightTitle: data.rightTitle || "Option B",
      leftContent: data.leftContent || data.before || "",
      rightContent: data.rightContent || data.after || ""
    },
    colors,
    fonts
  );
}

function renderTimeline(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  const items = data.timeline.length
    ? data.timeline
    : data.steps.map((step, index) => ({
        date: `${index + 1}`,
        title: step.title,
        description: step.description
      }));

  if (!items.length) {
    addBulletList(slide, data.bullets, colors, fonts);
    return;
  }

  const count = Math.min(items.length, 6);
  const startX = 0.95;
  const gap = 11.4 / Math.max(count - 1, 1);

  slide.addShape("line", {
    x: startX,
    y: 3.25,
    w: gap * (count - 1),
    h: 0,
    line: { color: colors.border, width: 3 }
  });

  items.slice(0, count).forEach((item, index) => {
    const x = startX + index * gap;

    slide.addShape("ellipse", {
      x: x - 0.12,
      y: 3.13,
      w: 0.24,
      h: 0.24,
      line: { color: colors.primary, width: 1 },
      fill: { color: colors.accent }
    });

    slide.addText(item.date || "", {
      x: x - 0.65,
      y: 2.45,
      w: 1.3,
      h: 0.35,
      fontFace: fonts.head,
      fontSize: 14,
      bold: true,
      color: colors.primary,
      align: "center",
      margin: 0,
      fit: "shrink"
    });

    slide.addText(item.title || "", {
      x: x - 0.9,
      y: 3.65,
      w: 1.8,
      h: 0.6,
      fontFace: fonts.head,
      fontSize: 12,
      bold: true,
      color: colors.foreground,
      align: "center",
      margin: 0,
      fit: "shrink"
    });

    slide.addText(item.description || "", {
      x: x - 0.9,
      y: 4.35,
      w: 1.8,
      h: 1.2,
      fontFace: fonts.body,
      fontSize: 9,
      color: colors.secondary,
      align: "center",
      margin: 0.03,
      fit: "shrink",
      valign: "top"
    });
  });
}

function renderProcess(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  const steps = data.steps.length
    ? data.steps
    : data.bullets.map((item) => ({
        title: item.text,
        description: item.detail
      }));

  const list = steps.slice(0, 6);
  if (!list.length) return;

  const gap = 0.22;
  const width = (11.9 - gap * (list.length - 1)) / list.length;

  list.forEach((step, index) => {
    const x = 0.7 + index * (width + gap);

    slide.addShape("roundRect", {
      x,
      y: 2.35,
      w: width,
      h: 2.85,
      line: { color: colors.border, width: 1 },
      fill: { color: colors.surface }
    });

    slide.addShape("ellipse", {
      x: x + width / 2 - 0.28,
      y: 2.05,
      w: 0.56,
      h: 0.56,
      line: { color: colors.primary, transparency: 100 },
      fill: { color: colors.primary }
    });

    slide.addText(String(index + 1), {
      x: x + width / 2 - 0.2,
      y: 2.19,
      w: 0.4,
      h: 0.22,
      fontFace: fonts.head,
      fontSize: 13,
      bold: true,
      color: "FFFFFF",
      align: "center",
      margin: 0
    });

    slide.addText(step.title || "", {
      x: x + 0.14,
      y: 3,
      w: width - 0.28,
      h: 0.65,
      fontFace: fonts.head,
      fontSize: 14,
      bold: true,
      color: colors.foreground,
      align: "center",
      margin: 0,
      fit: "shrink"
    });

    slide.addText(step.description || "", {
      x: x + 0.15,
      y: 3.8,
      w: width - 0.3,
      h: 1,
      fontFace: fonts.body,
      fontSize: 10,
      color: colors.secondary,
      align: "center",
      margin: 0.03,
      fit: "shrink",
      valign: "top"
    });
  });
}

function renderStats(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  const stats = data.stats.length
    ? data.stats
    : data.cards.map((card) => ({
        label: card.title,
        value: card.value,
        description: card.description
      }));

  if (!stats.length) {
    addBulletList(slide, data.bullets, colors, fonts);
    return;
  }

  const count = Math.min(stats.length, 4);
  const gap = 0.25;
  const width = (11.9 - gap * (count - 1)) / count;

  stats.slice(0, 4).forEach((stat, index) => {
    const x = 0.7 + index * (width + gap);

    slide.addShape("roundRect", {
      x,
      y: 2.35,
      w: width,
      h: 2.65,
      line: { color: colors.border, width: 1 },
      fill: { color: colors.surface }
    });

    slide.addText(stat.value || "—", {
      x: x + 0.15,
      y: 2.75,
      w: width - 0.3,
      h: 0.8,
      fontFace: fonts.head,
      fontSize: 30,
      bold: true,
      color: colors.primary,
      align: "center",
      margin: 0,
      fit: "shrink"
    });

    slide.addText(stat.label || "", {
      x: x + 0.15,
      y: 3.7,
      w: width - 0.3,
      h: 0.4,
      fontFace: fonts.head,
      fontSize: 14,
      bold: true,
      color: colors.foreground,
      align: "center",
      margin: 0,
      fit: "shrink"
    });

    slide.addText(stat.description || "", {
      x: x + 0.15,
      y: 4.2,
      w: width - 0.3,
      h: 0.5,
      fontFace: fonts.body,
      fontSize: 9,
      color: colors.secondary,
      align: "center",
      margin: 0,
      fit: "shrink"
    });
  });
}

function renderQuote(slide, data, colors, fonts) {
  slide.background = { color: colors.primary };

  slide.addText("“", {
    x: 0.9,
    y: 1.05,
    w: 1.2,
    h: 1.3,
    fontFace: fonts.head,
    fontSize: 90,
    color: colors.accent,
    margin: 0
  });

  slide.addText(data.quote || data.body || data.title, {
    x: 1.25,
    y: 2.1,
    w: 10.8,
    h: 2.1,
    fontFace: fonts.head,
    fontSize: 25,
    bold: true,
    color: "FFFFFF",
    align: "center",
    valign: "mid",
    margin: 0.05,
    fit: "shrink"
  });

  if (data.author) {
    slide.addText(data.author, {
      x: 2,
      y: 4.55,
      w: 9.3,
      h: 0.4,
      fontFace: fonts.body,
      fontSize: 13,
      color: "E2E8F0",
      align: "center",
      margin: 0
    });
  }
}

function renderProblemSolution(slide, data, colors, fonts) {
  renderTwoColumn(
    slide,
    {
      ...data,
      leftTitle: "Problem",
      rightTitle: "Solution",
      leftContent: data.problem || data.leftContent,
      rightContent: data.solution || data.rightContent
    },
    colors,
    fonts
  );
}

function renderBeforeAfter(slide, data, colors, fonts) {
  renderTwoColumn(
    slide,
    {
      ...data,
      leftTitle: "Before",
      rightTitle: "After",
      leftContent: data.before || data.leftContent,
      rightContent: data.after || data.rightContent
    },
    colors,
    fonts
  );
}

function renderProsCons(slide, data, colors, fonts) {
  renderTwoColumn(
    slide,
    {
      ...data,
      leftTitle: data.leftTitle || "Advantages",
      rightTitle: data.rightTitle || "Limitations",
      leftContent: data.pros.join("\n\n") || data.leftContent,
      rightContent: data.cons.join("\n\n") || data.rightContent
    },
    colors,
    fonts
  );
}

function renderFlow(slide, data, colors, fonts) {
  renderProcess(slide, data, colors, fonts);
}

function renderGrid(slide, data, colors, fonts) {
  renderCards(slide, data, colors, fonts);
}

function renderDiagram(slide, data, colors, fonts) {
  const items = data.steps.length
    ? data.steps
    : data.cards.map((card) => ({
        title: card.title,
        description: card.description
      }));

  if (!items.length) {
    renderBullets(slide, data, colors, fonts);
    return;
  }

  addTitle(slide, data.title, { fontFace: fonts.head });

  const centerX = WIDTH / 2;
  const centerY = 4.05;
  const radiusX = 3.8;
  const radiusY = 1.55;

  slide.addShape("ellipse", {
    x: centerX - 1.1,
    y: centerY - 0.55,
    w: 2.2,
    h: 1.1,
    line: { color: colors.primary, width: 1 },
    fill: { color: colors.primary }
  });

  slide.addText(data.title, {
    x: centerX - 0.95,
    y: centerY - 0.25,
    w: 1.9,
    h: 0.5,
    fontFace: fonts.head,
    fontSize: 12,
    bold: true,
    color: "FFFFFF",
    align: "center",
    valign: "mid",
    margin: 0,
    fit: "shrink"
  });

  const count = Math.min(items.length, 6);

  items.slice(0, count).forEach((item, index) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const x = centerX + Math.cos(angle) * radiusX;
    const y = centerY + Math.sin(angle) * radiusY;

    slide.addShape("line", {
      x: centerX,
      y: centerY,
      w: x - centerX,
      h: y - centerY,
      line: { color: colors.border, width: 1.5, beginArrowType: "none", endArrowType: "triangle" }
    });

    slide.addShape("roundRect", {
      x: x - 1.1,
      y: y - 0.45,
      w: 2.2,
      h: 0.9,
      line: { color: colors.border, width: 1 },
      fill: { color: colors.surface }
    });

    slide.addText(item.title || "", {
      x: x - 0.95,
      y: y - 0.3,
      w: 1.9,
      h: 0.6,
      fontFace: fonts.head,
      fontSize: 11,
      bold: true,
      color: colors.foreground,
      align: "center",
      valign: "mid",
      margin: 0,
      fit: "shrink"
    });
  });
}

function renderChart(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  if (!data.chartData) {
    addBulletList(slide, data.bullets, colors, fonts);
    return;
  }

  const chart = data.chartData;

  const chartType =
    chart.type === "line"
      ? "line"
      : chart.type === "pie"
      ? "pie"
      : "bar";

  const pptChartType =
    chartType === "line"
      ? "line"
      : chartType === "pie"
      ? "pie"
      : "bar";

  const series = [
    {
      name: chart.title || data.title,
      labels: chart.labels,
      values: chart.values
    }
  ];

  slide.addChart(pptChartType, series, {
    x: 1.2,
    y: 1.8,
    w: 10.9,
    h: 4.7,
    showTitle: false,
    showLegend: chartType === "pie",
    showValue: true,
    showCategoryName: false,
    showPercent: chartType === "pie",
    catAxisLabelFontFace: fonts.body,
    catAxisLabelFontSize: 11,
    valAxisLabelFontFace: fonts.body,
    valAxisLabelFontSize: 10,
    chartColors: [colors.primary, colors.accent, colors.secondary, colors.success],
    showCatName: false,
    showValAxisTitle: false,
    showCatAxisTitle: false,
    showBorder: false,
    showGridLines: true
  });
}

function renderTable(slide, data, colors, fonts) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  if (!data.table) {
    addBulletList(slide, data.bullets, colors, fonts);
    return;
  }

  const rows = [
    data.table.headers.map((text) => ({
      text,
      options: {
        bold: true,
        color: "FFFFFF",
        fill: colors.primary,
        fontFace: fonts.head,
        fontSize: 12,
        margin: 0.1
      }
    })),
    ...data.table.rows.map((row) =>
      row.map((text) => ({
        text,
        options: {
          color: colors.foreground,
          fill: colors.surface,
          fontFace: fonts.body,
          fontSize: 10,
          margin: 0.1
        }
      }))
    )
  ];

  slide.addTable(rows, {
    x: 0.7,
    y: 1.85,
    w: 11.95,
    h: 4.6,
    border: { type: "solid", color: colors.border, pt: 0.8 },
    colW: Array(data.table.headers.length).fill(
      11.95 / data.table.headers.length
    ),
    rowH: 0.55,
    autoFit: true,
    margin: 0.08,
    fontFace: fonts.body,
    fontSize: 10,
    color: colors.foreground,
    valign: "mid",
    breakLine: false
  });
}

function renderSummary(slide, data, colors, fonts) {
  addTitle(slide, data.title || "Key Takeaways", {
    fontFace: fonts.head,
    fontSize: 29
  });

  addBulletList(slide, data.bullets, colors, fonts, 0.9, 1.8, 11.5);

  if (data.takeaway) {
    slide.addShape("roundRect", {
      x: 0.8,
      y: 5.8,
      w: 11.7,
      h: 0.72,
      line: { color: colors.accent, width: 1 },
      fill: { color: colors.muted }
    });

    slide.addText(data.takeaway, {
      x: 1.05,
      y: 5.96,
      w: 11.2,
      h: 0.38,
      fontFace: fonts.head,
      fontSize: 13,
      bold: true,
      color: colors.foreground,
      align: "center",
      margin: 0,
      fit: "shrink"
    });
  }
}

function renderThanks(slide, data, colors, fonts) {
  slide.background = { color: colors.primary };

  slide.addShape("ellipse", {
    x: 9.3,
    y: -1.2,
    w: 5,
    h: 5,
    line: { color: colors.accent, transparency: 100 },
    fill: { color: colors.accent, transparency: 60 }
  });

  slide.addText(data.title || "Thank You", {
    x: 1,
    y: 2.5,
    w: 11,
    h: 1,
    fontFace: fonts.head,
    fontSize: 38,
    bold: true,
    color: "FFFFFF",
    align: "center",
    margin: 0,
    fit: "shrink"
  });

  if (data.subtitle || data.body) {
    slide.addText(data.subtitle || data.body, {
      x: 1.5,
      y: 3.7,
      w: 10,
      h: 0.6,
      fontFace: fonts.body,
      fontSize: 16,
      color: "E2E8F0",
      align: "center",
      margin: 0,
      fit: "shrink"
    });
  }
}

function renderImageText(slide, data, colors, fonts, reverse = false) {
  addTitle(slide, data.title, { fontFace: fonts.head });

  const imageX = reverse ? 7.0 : 0.8;
  const textX = reverse ? 0.8 : 7.0;

  slide.addShape("roundRect", {
    x: imageX,
    y: 1.9,
    w: 5.5,
    h: 4.6,
    line: { color: colors.border, width: 1 },
    fill: { color: colors.muted }
  });

  slide.addText("VISUAL", {
    x: imageX + 1.8,
    y: 3.75,
    w: 1.9,
    h: 0.4,
    fontFace: fonts.head,
    fontSize: 16,
    bold: true,
    color: colors.secondary,
    align: "center",
    margin: 0
  });

  addBody(slide, data.body || data.bullets.map((x) => x.text).join("\n\n"), colors, fonts, {
    x: textX,
    y: 2.2,
    w: 5.5,
    h: 4,
    fontSize: 15
  });
}

function renderFullImage(slide, data, colors, fonts) {
  slide.background = { color: colors.primary };

  slide.addShape("rect", {
    x: 0,
    y: 0,
    w: WIDTH,
    h: HEIGHT,
    line: { color: colors.primary, transparency: 100 },
    fill: { color: colors.primary }
  });

  slide.addText(data.title, {
    x: 0.8,
    y: 5.3,
    w: 11.7,
    h: 0.85,
    fontFace: fonts.head,
    fontSize: 30,
    bold: true,
    color: "FFFFFF",
    margin: 0,
    fit: "shrink"
  });

  if (data.subtitle) {
    slide.addText(data.subtitle, {
      x: 0.8,
      y: 6.2,
      w: 11.7,
      h: 0.45,
      fontFace: fonts.body,
      fontSize: 14,
      color: "E2E8F0",
      margin: 0,
      fit: "shrink"
    });
  }
}

function renderSlide(slide, data, colors, fonts) {
  const renderers = {
    title: renderTitle,
    section: renderSection,
    bullets: renderBullets,
    twoColumn: renderTwoColumn,
    cards: renderCards,
    comparison: renderComparison,
    timeline: renderTimeline,
    process: renderProcess,
    stats: renderStats,
    quote: renderQuote,
    flow: renderFlow,
    grid: renderGrid,
    problemSolution: renderProblemSolution,
    beforeAfter: renderBeforeAfter,
    prosCons: renderProsCons,
    diagram: renderDiagram,
    chart: renderChart,
    table: renderTable,
    summary: renderSummary,
    thanks: renderThanks,
    imageText: (s, d, c, f) => renderImageText(s, d, c, f, false),
    textImage: (s, d, c, f) => renderImageText(s, d, c, f, true),
    fullImage: renderFullImage
  };

  const renderer = renderers[data.layout] || renderBullets;

  renderer(slide, data, colors, fonts);
}

function addNotes(slide, data, options) {
  if (options.narration === "None") return;

  const notes = data.notes || data.body || data.bullets
    .map((item) => `${item.text}. ${item.detail}`)
    .join("\n");

  if (!notes) return;

  try {
    slide.addNotes(notes);
  } catch (error) {
    // Speaker notes are optional for unsupported PptxGenJS versions.
  }
}

function getTransitionXml(mode) {
  const transitions = {
    Fade: '<p:transition spd="med"><p:fade/></p:transition>',
    Push: '<p:transition spd="med"><p:push dir="l"/></p:transition>',
    Wipe: '<p:transition spd="med"><p:wipe dir="l"/></p:transition>'
  };

  return transitions[mode] || "";
}

function getAnimationXml(mode) {
  if (mode === "Fade") {
    return `<p:timing>
      <p:tnLst>
        <p:par>
          <p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">
            <p:childTnLst>
              <p:par>
                <p:cTn id="2" fill="hold">
                  <p:childTnLst>
                    <p:par>
                      <p:cTn id="3" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect">
                        <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                        <p:childTnLst>
                          <p:set>
                            <p:cBhvr>
                              <p:cTn id="4" dur="1" fill="hold"/>
                              <p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>
                              <p:tgtEl><p:spTgt spid="2"/></p:tgtEl>
                            </p:cBhvr>
                            <p:to><p:strVal val="visible"/></p:to>
                          </p:set>
                        </p:childTnLst>
                      </p:cTn>
                    </p:par>
                  </p:childTnLst>
                </p:cTn>
              </p:par>
            </p:childTnLst>
          </p:cTn>
        </p:par>
      </p:tnLst>
    </p:timing>`;
  }

  if (mode === "Appear") {
    return getAnimationXml("Fade");
  }

  return "";
}

async function applySlideEffects(filePath, options) {
  if (
    options.transitions === "None" &&
    options.animations === "None"
  ) {
    return;
  }

  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const slideFiles = Object.keys(zip.files).filter(
    (name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)
  );

  for (const name of slideFiles) {
    let xml = await zip.file(name).async("string");

    const transition = getTransitionXml(options.transitions);

    if (transition && !xml.includes("<p:transition")) {
      xml = xml.replace("</p:sld>", `${transition}</p:sld>`);
    }

    const animation = getAnimationXml(options.animations);

    if (animation && !xml.includes("<p:timing>")) {
      xml = xml.replace("</p:sld>", `${animation}</p:sld>`);
    }

    zip.file(name, xml);
  }

  const output = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 }
  });

  fs.writeFileSync(filePath, output);
}

function validateGeneratedFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error("PPT file was not created.");
  }

  const stat = fs.statSync(filePath);

  if (stat.size < 1500) {
    throw new Error("Generated PPT file is unexpectedly small.");
  }

  return {
    size: stat.size,
    path: filePath
  };
}

async function buildPPTX(slides, options, filePath) {
  const pptx = new PptxGenJS();

  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "AI Interview";
  pptx.subject = options.topic;
  pptx.title = options.topic;
  pptx.company = "AI Interview";
  pptx.lang = options.language === "Hindi" ? "hi-IN" : "en-US";
  pptx.theme = {
    headFontFace: getThemeFonts(options.theme, options.language).head,
    bodyFontFace: getThemeFonts(options.theme, options.language).body,
    lang: options.language === "Hindi" ? "hi-IN" : "en-US"
  };

  pptx.defineSlideMaster({
    title: "MASTER",
    background: { color: getPalette(options.theme).background },
    objects: []
  });

  const colors = getPalette(options.theme);
  const fonts = getThemeFonts(options.theme, options.language);

  for (const data of slides) {
    const slide = pptx.addSlide("MASTER");

    slide.margin = 0;
    slide.background = { color: colors.background };

    renderSlide(slide, data, colors, fonts);

    if (
      !["title", "section", "quote", "thanks", "fullImage"].includes(
        data.layout
      )
    ) {
      addBackground(slide, colors);
      addFooter(slide, data, colors, fonts);
    }

    addNotes(slide, data, options);
  }

  await pptx.writeFile({ fileName: filePath });

  await applySlideEffects(filePath, options);

  return validateGeneratedFile(filePath);
}

async function generatePPT(options = {}, userId = null) {
  const validation = validatePPTOptions(options);

  if (!validation.valid) {
    const error = new Error(validation.errors.join(" "));
    error.statusCode = 400;
    throw error;
  }

  const normalized = validation.value;

  ensureDir(PPT_DIR);

  const fileName = makeFileName(normalized.topic);
  const filePath = path.join(PPT_DIR, fileName);

  let slides;

  try {
    slides = await generateSlideContent(normalized);
  } catch (error) {
    console.error("[PPT] AI content generation failed:", error.message);

    throw new Error(
      `Professional slide content could not be generated: ${error.message}`
    );
  }

  if (!slides || slides.length < MIN_SLIDES) {
    throw new Error("Not enough slides were generated.");
  }

  try {
    const fileInfo = await buildPPTX(slides, normalized, filePath);

    return {
      success: true,
      fileName,
      filePath,
      path: filePath,
      downloadUrl: `/api/ppt/download/${encodeURIComponent(fileName)}`,
      topic: normalized.topic,
      slideCount: slides.length,
      language: normalized.language,
      type: normalized.type,
      theme: normalized.theme,
      size: fileInfo.size,
      userId: userId || null,
      slides
    };
  } catch (error) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}

    console.error("[PPT] File generation failed:", error);

    throw error;
  }
}

async function cleanOldPPTFiles(maxAgeHours = 72) {
  ensureDir(PPT_DIR);

  const maxAge = maxAgeHours * 60 * 60 * 1000;
  const now = Date.now();

  let deleted = 0;

  for (const file of fs.readdirSync(PPT_DIR)) {
    const filePath = path.join(PPT_DIR, file);

    try {
      const stat = fs.statSync(filePath);

      if (
        stat.isFile() &&
        file.toLowerCase().endsWith(".pptx") &&
        now - stat.mtimeMs > maxAge
      ) {
        fs.unlinkSync(filePath);
        deleted++;
      }
    } catch (error) {
      console.warn("[PPT] Cleanup skipped:", file, error.message);
    }
  }

  return { deleted };
}

function extractChartData(slide) {
  if (!slide) return null;

  return normalizeChartData(slide.chartData || slide.chart);
}

module.exports = {
  generatePPT,
  validatePPTOptions,
  isSafeFileName,
  cleanOldPPTFiles,
  extractChartData,
  PPT_DIR,
  MIN_SLIDES,
  MAX_SLIDES,
  LANGUAGES,
  TYPES,
  THEME_NAMES: Array.isArray(THEMES)
    ? THEMES.map((theme) => theme.name || theme.id).filter(Boolean)
    : Object.keys(THEMES || {}),
  LAYOUT_STYLES,
  TRANSITION_MODES,
  ANIMATION_MODES,
  CHART_MODES,
  NARRATION_MODES,
  KNOWN_LAYOUTS
};