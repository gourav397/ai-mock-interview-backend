
/*
 * ============================================================
 * ALEX — AGENT ASSISTANT CORE
 * Version: 2.1.0
 * ============================================================
 *
 * PURPOSE
 * -------
 * ALEX ka unified assistant core.
 *
 * This layer gives ALEX one stable interface for:
 *
 *   • Normal conversation
 *   • Memory
 *   • Web research
 *   • Computer tools
 *   • Autonomous tasks
 *   • Project/system operations
 *   • Capability inspection
 *   • Live weather
 *   • Weather forecast (up to 16 days, API permitting)
 *   • Historical weather (archive availability permitting)
 *
 * IMPORTANT
 * ---------
 * This file does not bypass authentication, permissions,
 * allowlists, runtime checks, or WindowsAgent authentication.
 *
 * ============================================================
 */

"use strict";

const {
  getAgentConversationGateway,
} = require("./AgentConversationGateway");

const {
  getAgentGoalRouter,
} = require("./AgentGoalRouter");

const {
  getAgentCapabilityHub,
} = require("./AgentCapabilityHub");

// ============================================================
// CONSTANTS
// ============================================================

const VERSION = "2.1.0";

const STATUS = Object.freeze({
  COMPLETED: "completed",
  PROCESSING: "processing",
  FAILED: "failed",
  NEEDS_CONFIRMATION: "waiting_confirmation",
  NEEDS_CLARIFICATION: "needs_clarification",
  PLANNED: "planned",
  UNAVAILABLE: "capability_unavailable",
});

const ROUTES = Object.freeze({
  CHAT: "chat",
  MEMORY: "memory",
  TOOL: "tool",
  RESEARCH: "research",
  AUTONOMOUS: "autonomous",
  CLARIFICATION: "clarification",
  UNKNOWN: "unknown",
});

// ============================================================
// HELPERS
// ============================================================

function stringValue(value) {
  if (
    value === null ||
    value === undefined
  ) {
    return "";
  }

  return String(value).trim();
}

function objectValue(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return {};
  }

  return value;
}

function getErrorMessage(error) {
  return (
    error?.message ||
    error?.reason ||
    String(error || "Unknown error")
  );
}

function hasMethod(target, method) {
  return Boolean(
    target &&
    typeof target[method] === "function"
  );
}

function normalizeRole(value) {
  return stringValue(value).toLowerCase();
}

function isOwnerContext(context = {}) {
  const user = context?.user || {};
  const owner = context?.owner || {};

  const userRole = normalizeRole(user.role);
  const ownerRole = normalizeRole(owner.role);

  return (
    user.isOwner === true ||
    user.isAdmin === true ||
    owner.isOwner === true ||
    owner.isAdmin === true ||
    userRole === "owner" ||
    userRole === "admin" ||
    ownerRole === "owner" ||
    ownerRole === "admin"
  );
}

function getAccessMode(context = {}) {
  return isOwnerContext(context)
    ? "owner"
    : "user";
}

function normalizeSessionId(sessionId) {
  const value = stringValue(sessionId);

  return (
    value ||
    `alex-session-${Date.now()}`
  );
}

// ============================================================
// WEATHER DATE HELPERS
// ============================================================

function padNumber(value) {
  return String(value).padStart(2, "0");
}

function formatDateISO(date) {
  return [
    date.getUTCFullYear(),
    padNumber(date.getUTCMonth() + 1),
    padNumber(date.getUTCDate()),
  ].join("-");
}

function parseISODate(value) {
  const match = stringValue(value).match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})$/
  );

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return formatDateISO(date);
}

function parseWrittenDate(message) {
  const text = stringValue(message);

  // YYYY-MM-DD
  const isoMatch = text.match(
    /\b(\d{4}-\d{1,2}-\d{1,2})\b/
  );

  if (isoMatch) {
    return parseISODate(isoMatch[1]);
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const localMatch = text.match(
    /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/
  );

  if (!localMatch) {
    return null;
  }

  const day = Number(localMatch[1]);
  const month = Number(localMatch[2]);
  const year = Number(localMatch[3]);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return formatDateISO(date);
}

function shiftDate(dateString, amount, unit) {
  const parsed = parseISODate(dateString);

  if (!parsed) {
    throw new Error("Invalid weather date.");
  }

  const date = new Date(
    `${parsed}T12:00:00.000Z`
  );

  const normalizedUnit =
    stringValue(unit).toLowerCase();

  if (
    normalizedUnit === "year" ||
    normalizedUnit === "years" ||
    normalizedUnit === "saal"
  ) {
    date.setUTCFullYear(
      date.getUTCFullYear() + amount
    );
  } else if (
    normalizedUnit === "month" ||
    normalizedUnit === "months" ||
    normalizedUnit === "mahina" ||
    normalizedUnit === "mahine"
  ) {
    date.setUTCMonth(
      date.getUTCMonth() + amount
    );
  } else if (
    normalizedUnit === "week" ||
    normalizedUnit === "weeks" ||
    normalizedUnit === "hafta" ||
    normalizedUnit === "hafte"
  ) {
    date.setUTCDate(
      date.getUTCDate() + amount * 7
    );
  } else {
    date.setUTCDate(
      date.getUTCDate() + amount
    );
  }

  return formatDateISO(date);
}

function daysBetween(startDate, endDate) {
  const start = parseISODate(startDate);
  const end = parseISODate(endDate);

  if (!start || !end) {
    return 0;
  }

  const startTime = new Date(
    `${start}T00:00:00.000Z`
  ).getTime();

  const endTime = new Date(
    `${end}T00:00:00.000Z`
  ).getTime();

  return Math.round(
    (endTime - startTime) / 86400000
  );
}

function formatDisplayDate(dateString) {
  const parsed = parseISODate(dateString);

  if (!parsed) {
    return stringValue(dateString) || "Unknown date";
  }

  const date = new Date(
    `${parsed}T12:00:00.000Z`
  );

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getTodayISO() {
  return formatDateISO(new Date());
}

// ============================================================
// LIVE WEATHER HELPERS
// Read-only public weather data from Open-Meteo.
// ============================================================

function isWeatherRequest(message) {
  const text = stringValue(message);

  if (!text) {
    return false;
  }

  return (
    /\bweather\b/i.test(text) ||
    /\bforecast\b/i.test(text) ||
    /\btemp(?:erature|ature)?\b/i.test(text) ||
    /\bmausam\b/i.test(text) ||
    /\btaapman\b/i.test(text) ||
    /\btapman\b/i.test(text) ||
    /\bhumidity\b/i.test(text) ||
    /\brainfall\b/i.test(text) ||
    /\brain\b/i.test(text) ||
    /\bbarish\b/i.test(text) ||
    /\bbaarish\b/i.test(text) ||
    /\bprecipitation\b/i.test(text) ||
    /\bwind speed\b/i.test(text) ||
    /तापमान|मौसम|बारिश|बरसात/.test(text)
  );
}

/*
 * Parse whether the user wants:
 *
 * current:
 *   Bhiwani ka weather batao
 *
 * forecast:
 *   Bhiwani ka kal ka weather
 *   agle 7 din ka forecast
 *
 * historical:
 *   10 din pehle ka weather
 *   2 saal pehle ka weather
 *   2024-01-15 ka weather
 */
function parseWeatherRequest(message) {
  const text = stringValue(message);
  const lower = text.toLowerCase();

  const today = getTodayISO();

  const explicitDate = parseWrittenDate(text);

  const historicalWords =
    /\b(ago|before|earlier|historical|history|pehle|pahle|purana|purane|pichhle|pichle|previous|last year|last month|last week)\b/i
      .test(lower);

  const relativeMatch = lower.match(
    /\b(\d{1,4})\s*(days?|din|dino|day|weeks?|hafte?|hafton|months?|mahine?|mahino|years?|saal|saalon)\s*(?:ago|pehle|pahle|back|earlier)?\b/i
  );

  const reverseRelativeMatch = lower.match(
    /\b(?:ago|pehle|pahle|back)\s*(\d{1,4})\s*(days?|din|weeks?|hafte?|months?|mahine?|years?|saal)\b/i
  );

  if (
    explicitDate &&
    (
      historicalWords ||
      daysBetween(explicitDate, today) >= 0
    )
  ) {
    const difference = daysBetween(
      explicitDate,
      today
    );

    if (difference >= 0) {
      return {
        mode: "historical",
        startDate: explicitDate,
        endDate: explicitDate,
        requestedDays: 1,
        description: "specified historical date",
      };
    }

    return {
      mode: "forecast",
      startDate: explicitDate,
      endDate: explicitDate,
      requestedDays: 1,
      description: "specified forecast date",
    };
  }

  const relative = relativeMatch || reverseRelativeMatch;

  if (relative && historicalWords) {
    const amount = Number(relative[1]);

    const unit = stringValue(relative[2])
      .toLowerCase();

    if (
      Number.isFinite(amount) &&
      amount > 0 &&
      amount <= 10000
    ) {
      const normalizedUnit =
        /year|saal/.test(unit)
          ? "years"
          : /month|mahine|mahino/.test(unit)
            ? "months"
            : /week|hafte|hafton/.test(unit)
              ? "weeks"
              : "days";

      const historicalDate = shiftDate(
        today,
        -amount,
        normalizedUnit
      );

      return {
        mode: "historical",
        startDate: historicalDate,
        endDate: historicalDate,
        requestedDays: 1,
        description: `${amount} ${normalizedUnit} ago`,
      };
    }
  }

  // Explicit "N days ago" / "N din pehle"
  const agoMatch = lower.match(
    /\b(\d{1,4})\s*(days?|din|dino|weeks?|hafte?|months?|mahine?|years?|saal)\s*(ago|pehle|pahle|back)\b/i
  );

  if (agoMatch) {
    const amount = Number(agoMatch[1]);
    const unit = stringValue(agoMatch[2]).toLowerCase();

    if (amount > 0 && amount <= 10000) {
      const normalizedUnit =
        /year|saal/.test(unit)
          ? "years"
          : /month|mahine/.test(unit)
            ? "months"
            : /week|hafte/.test(unit)
              ? "weeks"
              : "days";

      const historicalDate = shiftDate(
        today,
        -amount,
        normalizedUnit
      );

      return {
        mode: "historical",
        startDate: historicalDate,
        endDate: historicalDate,
        requestedDays: 1,
        description: `${amount} ${normalizedUnit} ago`,
      };
    }
  }

  // Explicit tomorrow: "kal" is interpreted as tomorrow
  // unless the message explicitly indicates a past date.
  const tomorrowRequested =
    /\b(tomorrow|tomorrow's|kal|agle din|agla din|next day)\b/i
      .test(lower);

  const forecastRequested =
    /\b(forecast|upcoming|next|agle|agli|agla|aane wale|aane wala|coming|weather forecast)\b/i
      .test(lower);

  const weekRequested =
    /\b(week|weekly|hafta|hafte|hafton|7 days|7 din|saat din|one week|1 week)\b/i
      .test(lower);

  const requestedDaysMatch = lower.match(
    /\b(\d{1,2})\s*(days?|din|dino)\b/i
  );

  if (tomorrowRequested) {
    const tomorrow = shiftDate(today, 1, "days");

    return {
      mode: "forecast",
      startDate: tomorrow,
      endDate: tomorrow,
      requestedDays: 1,
      targetDay: 1,
      description: "tomorrow",
    };
  }

  if (forecastRequested || weekRequested) {
    let days = 7;

    if (requestedDaysMatch) {
      days = Number(requestedDaysMatch[1]);
    }

    const weekMatch = lower.match(
      /\b(\d{1,2})\s*(weeks?|hafte?)\b/i
    );

    if (weekMatch) {
      days = Number(weekMatch[1]) * 7;
    }

    days = Math.max(
      1,
      Math.min(days, 16)
    );

    return {
      mode: "forecast",
      startDate: today,
      endDate: shiftDate(today, days - 1, "days"),
      requestedDays: days,
      description: `${days}-day forecast`,
    };
  }

  return {
    mode: "current",
    startDate: today,
    endDate: today,
    requestedDays: 1,
    description: "current weather",
  };
}

function extractWeatherLocation(message) {
  let text = stringValue(message);

  if (!text) {
    return "";
  }

  /*
   * Remove temporal expressions first so that words such as
   * "Bhiwani ka kal ka weather" resolve to Bhiwani.
   */
  text = text
    .replace(
      /\b\d{4}-\d{1,2}-\d{1,2}\b/g,
      " "
    )
    .replace(
      /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}\b/g,
      " "
    )
    .replace(
      /\b\d{1,4}\s*(?:days?|din|dino|weeks?|hafte?|months?|mahine?|years?|saal)\s*(?:ago|pehle|pahle|back|earlier)?\b/gi,
      " "
    )
    .replace(
      /\b(?:ago|pehle|pahle|back)\s*\d{1,4}\s*(?:days?|din|weeks?|hafte?|months?|mahine?|years?|saal)\b/gi,
      " "
    )
    .replace(
      /\b(?:today|tomorrow|yesterday|kal|aaj|parso|day after tomorrow|next week|this week|upcoming|forecast|historical|history|last year|last month|last week|agla|agle|agli|aane wale|aane wala|pichhle|pichle|purana|purane|abhi|currently|right now)\b/gi,
      " "
    );

  const stopWords = new Set([
    "ka", "ki", "ke",
    "hai", "hain", "h",
    "batao", "btao", "batana", "bta",
    "kitna", "kitni", "kitne", "kya",
    "weather", "forecast", "temperature",
    "temp", "tempature", "humidity",
    "rain", "rainfall", "precipitation",
    "mausam", "tapman", "taapman",
    "barish", "baarish", "degree", "degrees",
    "celsius", "fahrenheit", "dikhao",
    "kaisa", "kaisi", "kesa", "kesi",
    "me", "mein", "and", "or", "please",
    "tell", "show", "give", "what", "whats",
    "is", "the", "of", "for", "in", "at",
    "how", "much", "will", "be", "there",
    "temperature", "humidity", "wind",
    "speed", "tomorrow", "yesterday",
    "today", "now", "live", "current",
    "din", "pehle", "pahle", "ago",
    "saal", "mahine", "hafte",
  ]);

  const pattern =
    /(?:\bin\b|\bat\b|\bfor\b|\bme\b|\bmein\b)\s+([a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ'’-]*(?:\s+[a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ'’-]*){0,4})/gi;

  let match;
  let selectedLocation = "";

  while ((match = pattern.exec(text)) !== null) {
    const words = stringValue(match[1])
      .split(/\s+/)
      .filter(Boolean);

    const locationWords = [];

    for (const word of words) {
      const normalized = word
        .toLowerCase()
        .replace(/[.,!?;:]+$/g, "");

      if (
        !normalized ||
        stopWords.has(normalized)
      ) {
        break;
      }

      locationWords.push(word);
    }

    const candidate = locationWords
      .join(" ")
      .replace(/[.,!?;:]+$/g, "")
      .trim();

    if (candidate) {
      selectedLocation = candidate;
    }
  }

  /*
   * If no preposition-based location was found,
   * remove weather-related words and use the remaining text.
   */
  if (!selectedLocation) {
    const withoutWeatherWords = text
      .replace(
        /\b(what|whats|what's|is|the|weather|forecast|temperature|tempature|temp|humidity|rainfall|rain|today|tomorrow|yesterday|now|currently|right|please|tell|show|give|me|batao|btao|batana|bta|kitna|kitni|kitne|ka|ki|ke|hai|hain|h|abhi|aaj|kaisa|kaisi|degree|degrees|celsius|fahrenheit|mausam|tapman|taapman|barish|baarish|in|at|for|of|will|be|din|pehle|pahle|ago|saal|mahine|hafte|agle|agla|agli|forecast|historical|history|upcoming|next|week|weekly|days|day|months|years|ago|kal|parso)\b/gi,
        " "
      )
      .replace(/[?.,!;:]+/g, " ")
      .trim();

    const words = withoutWeatherWords
      .split(/\s+/)
      .filter(Boolean);

    const knownStates = new Set([
      "haryana", "punjab", "rajasthan",
      "delhi", "uttar", "pradesh",
      "himachal", "uttarakhand", "bihar",
      "jharkhand", "gujarat", "maharashtra",
      "goa", "karnataka", "kerala", "tamil",
      "nadu", "telangana", "andhra", "odisha",
      "assam", "sikkim", "manipur", "mizoram",
      "nagaland", "tripura", "meghalaya",
      "arunachal", "chhattisgarh", "madhya",
      "west", "bengal", "uttaranchal",
    ]);

    const filtered = words.filter(
      (word) =>
        !knownStates.has(
          word.toLowerCase()
        )
    );

    if (filtered.length > 0) {
      selectedLocation = filtered
        .slice(0, 3)
        .join(" ");
    }
  }

  return selectedLocation
    .replace(/\s+/g, " ")
    .trim();
}

function getWeatherDescription(code) {
  const descriptions = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    56: "Light freezing drizzle",
    57: "Dense freezing drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    66: "Light freezing rain",
    67: "Heavy freezing rain",
    71: "Slight snowfall",
    73: "Moderate snowfall",
    75: "Heavy snowfall",
    77: "Snow grains",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    85: "Slight snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm with slight hail",
    99: "Thunderstorm with heavy hail",
  };

  return descriptions[Number(code)] ||
    "Weather condition unavailable";
}

// ============================================================
// WEATHER LOCATION LOOKUP
// ============================================================

async function findWeatherLocation(location) {
  const normalizedLocation =
    stringValue(location);

  if (!normalizedLocation) {
    throw new Error(
      "City or location is required."
    );
  }

  if (typeof fetch !== "function") {
    throw new Error(
      "This Node.js runtime does not support fetch."
    );
  }

  const geocodingUrl = new URL(
    "https://geocoding-api.open-meteo.com/v1/search"
  );

  geocodingUrl.searchParams.set(
    "name",
    normalizedLocation
  );

  geocodingUrl.searchParams.set(
    "count",
    "10"
  );

  geocodingUrl.searchParams.set(
    "language",
    "en"
  );

  geocodingUrl.searchParams.set(
    "format",
    "json"
  );

  const response = await fetch(
    geocodingUrl.toString(),
    {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15000),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Weather location lookup failed (HTTP ${response.status}).`
    );
  }

  const data = await response.json();

  const results = Array.isArray(data?.results)
    ? data.results
    : [];

  if (results.length === 0) {
    throw new Error(
      `Location "${normalizedLocation}" was not found. Please provide a city name.`
    );
  }

  const place =
    results.find(
      (item) =>
        stringValue(item?.country_code)
          .toUpperCase() === "IN"
    ) || results[0];

  const latitude = Number(place.latitude);
  const longitude = Number(place.longitude);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    throw new Error(
      "The selected location has invalid coordinates."
    );
  }

  return {
    name: stringValue(place.name),
    region: stringValue(place.admin1),
    country: stringValue(place.country),
    countryCode: stringValue(place.country_code),
    latitude,
    longitude,
  };
}

// ============================================================
// WEATHER API FETCH
// Current, forecast and historical archive.
// ============================================================

async function fetchLiveWeather(
  location,
  request = {}
) {
  const normalizedRequest = {
    mode: "current",
    startDate: getTodayISO(),
    endDate: getTodayISO(),
    requestedDays: 1,
    ...objectValue(request),
  };

  const place =
    await findWeatherLocation(location);

  const mode =
    normalizedRequest.mode === "historical"
      ? "historical"
      : normalizedRequest.mode === "forecast"
        ? "forecast"
        : "current";

  const latitude = place.latitude;
  const longitude = place.longitude;

  const baseParams = (url) => {
    url.searchParams.set(
      "latitude",
      String(latitude)
    );

    url.searchParams.set(
      "longitude",
      String(longitude)
    );

    url.searchParams.set(
      "timezone",
      "auto"
    );

    url.searchParams.set(
      "temperature_unit",
      "celsius"
    );

    url.searchParams.set(
      "wind_speed_unit",
      "kmh"
    );

    url.searchParams.set(
      "precipitation_unit",
      "mm"
    );

    return url;
  };

  let endpoint;
  let apiUrl;

  if (mode === "historical") {
    endpoint =
      "https://archive-api.open-meteo.com/v1/archive";

    apiUrl = baseParams(new URL(endpoint));

    apiUrl.searchParams.set(
      "start_date",
      normalizedRequest.startDate
    );

    apiUrl.searchParams.set(
      "end_date",
      normalizedRequest.endDate
    );

    apiUrl.searchParams.set(
      "daily",
      [
        "weather_code",
        "temperature_2m_max",
        "temperature_2m_min",
        "precipitation_sum",
        "wind_speed_10m_max",
      ].join(",")
    );

    apiUrl.searchParams.set(
      "hourly",
      [
        "temperature_2m",
        "relative_humidity_2m",
        "precipitation",
        "weather_code",
        "wind_speed_10m",
      ].join(",")
    );
  } else {
    endpoint =
      "https://api.open-meteo.com/v1/forecast";

    apiUrl = baseParams(new URL(endpoint));

    apiUrl.searchParams.set(
      "daily",
      [
        "weather_code",
        "temperature_2m_max",
        "temperature_2m_min",
        "precipitation_sum",
        "precipitation_probability_max",
        "wind_speed_10m_max",
        "sunrise",
        "sunset",
      ].join(",")
    );

    const requestedDays = Math.max(
  1,
  Number(normalizedRequest.requestedDays) || 1
);

const targetDay = Number(normalizedRequest.targetDay) || 0;

const forecastDays = Math.min(
  Math.max(1, requestedDays + targetDay),
  16
);

apiUrl.searchParams.set(
  "forecast_days",
  String(forecastDays)
);

    apiUrl.searchParams.set(
      "hourly",
      [
        "temperature_2m",
        "relative_humidity_2m",
        "precipitation_probability",
        "precipitation",
        "weather_code",
        "wind_speed_10m",
      ].join(",")
    );

    if (mode === "current") {
      apiUrl.searchParams.set(
        "current",
        [
          "temperature_2m",
          "relative_humidity_2m",
          "apparent_temperature",
          "is_day",
          "precipitation",
          "rain",
          "weather_code",
          "wind_speed_10m",
          "wind_direction_10m",
        ].join(",")
      );
    }
  }

  const response = await fetch(
    apiUrl.toString(),
    {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20000),
    }
  );

  if (!response.ok) {
    const errorText = await response
      .text()
      .catch(() => "");

    throw new Error(
      `Weather service failed (HTTP ${response.status}). ${
        errorText.slice(0, 250)
      }`
    );
  }

  const data = await response.json();

  if (data?.error) {
    throw new Error(
      stringValue(data.reason) ||
      "The weather service returned an error."
    );
  }

  const result = {
    mode,
    provider: "Open-Meteo",
    location: place,
    timezone: stringValue(data?.timezone),
    timezoneAbbreviation: stringValue(
      data?.timezone_abbreviation
    ),
    current: null,
    daily: objectValue(data?.daily),
    hourly: objectValue(data?.hourly),
    units: {
      current: objectValue(data?.current_units),
      daily: objectValue(data?.daily_units),
      hourly: objectValue(data?.hourly_units),
    },
    request: {
  startDate: normalizedRequest.startDate,
  endDate: normalizedRequest.endDate,
  requestedDays: normalizedRequest.requestedDays,
  targetDay: normalizedRequest.targetDay ?? 0,
  description: normalizedRequest.description || mode,
},
  };

  if (mode === "current") {
    const current = objectValue(data?.current);

    if (
      current.temperature_2m === undefined ||
      current.temperature_2m === null
    ) {
      throw new Error(
        "The weather service did not return a current temperature."
      );
    }

    result.current = {
      temperatureC: Number(current.temperature_2m),

      feelsLikeC:
        current.apparent_temperature == null
          ? null
          : Number(current.apparent_temperature),

      humidity:
        current.relative_humidity_2m == null
          ? null
          : Number(current.relative_humidity_2m),

      isDay:
        current.is_day == null
          ? null
          : Number(current.is_day) === 1,

      precipitationMm:
        current.precipitation == null
          ? null
          : Number(current.precipitation),

      rainMm:
        current.rain == null
          ? null
          : Number(current.rain),

      weatherCode:
        current.weather_code == null
          ? null
          : Number(current.weather_code),

      windSpeedKmh:
        current.wind_speed_10m == null
          ? null
          : Number(current.wind_speed_10m),

      windDirection:
        current.wind_direction_10m == null
          ? null
          : Number(current.wind_direction_10m),

      time: stringValue(current.time),
    };
  }

  const dailyTimes = Array.isArray(data?.daily?.time)
    ? data.daily.time
    : [];

  if (dailyTimes.length === 0) {
    throw new Error(
      mode === "historical"
        ? "Historical weather data is not available for this date or location."
        : "The weather service returned no forecast dates."
    );
  }

  if (
    mode === "historical" &&
    !dailyTimes.includes(normalizedRequest.startDate)
  ) {
    throw new Error(
      `Historical weather data is unavailable for ${normalizedRequest.startDate}.`
    );
  }

  if (
    mode === "forecast" &&
    normalizedRequest.targetDay === 1
  ) {
    const tomorrow = normalizedRequest.startDate;

    if (!dailyTimes.includes(tomorrow)) {
      throw new Error(
        `Forecast data for ${tomorrow} is unavailable.`
      );
    }
  }

  return result;
}

// ============================================================
// WEATHER FORMATTING HELPERS
// ============================================================

function formatNumber(value, decimals = 1) {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(Number(value))
  ) {
    return "N/A";
  }

  return Number(value).toFixed(decimals);
}

function getDailyValue(daily, key, index) {
  const values = daily?.[key];

  if (!Array.isArray(values)) {
    return null;
  }

  const value = values[index];

  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(Number(value))
  ) {
    return null;
  }

  return Number(value);
}

function getHourlyIndex(hourly, date, hour) {
  const times = Array.isArray(hourly?.time)
    ? hourly.time
    : [];

  const prefix =
    `${date}T${padNumber(hour)}:`;

  return times.findIndex(
    (time) =>
      stringValue(time).startsWith(prefix)
  );
}

function getHourlyValue(hourly, key, index) {
  const values = hourly?.[key];

  if (
    !Array.isArray(values) ||
    index < 0
  ) {
    return null;
  }

  const value = values[index];

  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(Number(value))
  ) {
    return null;
  }

  return Number(value);
}

function getWeatherPlaceName(weather) {
  const location = objectValue(weather?.location);

  return [
    location.name,
    location.region,
    location.country,
  ]
    .filter(Boolean)
    .join(", ");
}

function formatCurrentWeatherReply(weather) {
  const location = weather.location;
  const current = weather.current;

  const placeName = [
    location.name,
    location.region,
    location.country,
  ]
    .filter(Boolean)
    .join(", ");

  const lines = [
    `🌦️ **${placeName} ka live weather**`,
    "",
    `🌡️ Temperature: ${formatNumber(current.temperatureC)}°C`,
  ];

  if (current.feelsLikeC !== null) {
    lines.push(
      `🤔 Feels like: ${formatNumber(current.feelsLikeC)}°C`
    );
  }

  if (current.humidity !== null) {
    lines.push(
      `💧 Humidity: ${formatNumber(current.humidity, 0)}%`
    );
  }

  if (current.weatherCode !== null) {
    lines.push(
      `☁️ Condition: ${getWeatherDescription(current.weatherCode)}`
    );
  }

  if (current.windSpeedKmh !== null) {
    lines.push(
      `💨 Wind speed: ${formatNumber(current.windSpeedKmh)} km/h`
    );
  }

  if (current.windDirection !== null) {
    lines.push(
      `🧭 Wind direction: ${formatNumber(current.windDirection, 0)}°`
    );
  }

  if (current.precipitationMm !== null) {
    lines.push(
      `🌧️ Precipitation: ${formatNumber(current.precipitationMm)} mm`
    );
  }

  if (current.rainMm !== null) {
    lines.push(
      `🌧️ Rain: ${formatNumber(current.rainMm)} mm`
    );
  }

  if (current.time) {
    lines.push(
      "",
      `🕒 Weather data time: ${current.time}${
        current.timezone
          ? ` (${current.timezone})`
          : ""
      }`
    );
  }

  lines.push(
    "",
    "_Source: Open-Meteo live weather API._"
  );

  return lines.join("\n");
}

function formatDailyWeatherLine(weather, index) {
  const daily = weather.daily || {};
  const date = daily.time?.[index];

  if (!date) {
    return "";
  }

  const condition = getDailyValue(
    daily,
    "weather_code",
    index
  );

  const maxTemp = getDailyValue(
    daily,
    "temperature_2m_max",
    index
  );

  const minTemp = getDailyValue(
    daily,
    "temperature_2m_min",
    index
  );

  const precipitation = getDailyValue(
    daily,
    "precipitation_sum",
    index
  );

  const precipitationProbability = getDailyValue(
    daily,
    "precipitation_probability_max",
    index
  );

  const windSpeed = getDailyValue(
    daily,
    "wind_speed_10m_max",
    index
  );

  const lines = [
    `**${formatDisplayDate(date)}**`,
    `☁️ ${condition === null ? "Condition unavailable" : getWeatherDescription(condition)}`,
    `🌡️ Max/Min: ${formatNumber(maxTemp)}°C / ${formatNumber(minTemp)}°C`,
  ];

  if (precipitationProbability !== null) {
    lines.push(
      `🌧️ Rain probability: ${formatNumber(precipitationProbability, 0)}%`
    );
  }

  if (precipitation !== null) {
    lines.push(
      `💧 Expected precipitation: ${formatNumber(precipitation)} mm`
    );
  }

  if (windSpeed !== null) {
    lines.push(
      `💨 Maximum wind: ${formatNumber(windSpeed)} km/h`
    );
  }

  const sunrise = daily.sunrise?.[index];
  const sunset = daily.sunset?.[index];

  if (sunrise) {
    lines.push(`🌅 Sunrise: ${sunrise}`);
  }

  if (sunset) {
    lines.push(`🌇 Sunset: ${sunset}`);
  }

  return lines.join("\n");
}

function formatHourlyWeather(weather, date) {
  const hourly = weather.hourly || {};

  const hours = [
    6, 9, 12, 15, 18, 21,
  ];

  const lines = [];

  for (const hour of hours) {
    const index = getHourlyIndex(
      hourly,
      date,
      hour
    );

    if (index < 0) {
      continue;
    }

    const temperature = getHourlyValue(
      hourly,
      "temperature_2m",
      index
    );

    const condition = getHourlyValue(
      hourly,
      "weather_code",
      index
    );

    const rainProbability = getHourlyValue(
      hourly,
      "precipitation_probability",
      index
    );

    const wind = getHourlyValue(
      hourly,
      "wind_speed_10m",
      index
    );

    const row = [
      `${padNumber(hour)}:00`,
      `${formatNumber(temperature)}°C`,
      condition === null
        ? ""
        : getWeatherDescription(condition),
    ].filter(Boolean);

    if (rainProbability !== null) {
      row.push(`Rain ${formatNumber(rainProbability, 0)}%`);
    }

    if (wind !== null) {
      row.push(`Wind ${formatNumber(wind)} km/h`);
    }

    lines.push(`• ${row.join(" | ")}`);
  }

  return lines;
}

function formatForecastWeatherReply(weather) {
  const placeName = getWeatherPlaceName(weather);
  const daily = weather.daily || {};
  const dates = Array.isArray(daily.time)
    ? daily.time
    : [];

  const requestedDays = Math.max(
    1,
    Number(weather.request?.requestedDays) || dates.length
  );

  const isTomorrow =
    weather.request?.description === "tomorrow" ||
    weather.request?.targetDay === 1;

  const reportDates = isTomorrow
    ? dates.filter(
        (date) =>
          date === weather.request?.startDate
      )
    : dates.slice(0, requestedDays);

  const lines = [
    `🌦️ **${placeName} ka weather forecast**`,
    "",
  ];

  if (isTomorrow) {
    lines.push(
      `📅 Date: ${formatDisplayDate(weather.request.startDate)}`,
      ""
    );
  } else {
    lines.push(
      `📅 Forecast: ${reportDates.length} day(s)`,
      ""
    );
  }

  for (const date of reportDates) {
    const index = dates.indexOf(date);

    if (index < 0) {
      continue;
    }

    lines.push(
      formatDailyWeatherLine(weather, index),
      ""
    );
  }

  if (isTomorrow && reportDates.length > 0) {
    const hourlyLines = formatHourlyWeather(
      weather,
      reportDates[0]
    );

    if (hourlyLines.length > 0) {
      lines.push(
        "**Hourly outlook**",
        ...hourlyLines,
        ""
      );
    }
  }

  lines.push(
    "_Note: Forecast conditions can change. Rain probability is not a guarantee of rain._",
    "",
    "_Source: Open-Meteo forecast API._"
  );

  return lines.join("\n");
}

function formatHistoricalWeatherReply(weather) {
  const placeName = getWeatherPlaceName(weather);
  const daily = weather.daily || {};
  const dates = Array.isArray(daily.time)
    ? daily.time
    : [];

  const targetDate =
    weather.request?.startDate ||
    dates[0];

  const index = dates.indexOf(targetDate);

  if (index < 0) {
    throw new Error(
      `Historical weather data is unavailable for ${targetDate}.`
    );
  }

  const lines = [
    `🗓️ **${placeName} ka historical weather**`,
    "",
    `📅 Date: ${formatDisplayDate(targetDate)}`,
    `☁️ Condition: ${
      getDailyValue(daily, "weather_code", index) === null
        ? "Unavailable"
        : getWeatherDescription(
            getDailyValue(daily, "weather_code", index)
          )
    }`,
    `🌡️ Maximum temperature: ${formatNumber(
      getDailyValue(daily, "temperature_2m_max", index)
    )}°C`,
    `🌡️ Minimum temperature: ${formatNumber(
      getDailyValue(daily, "temperature_2m_min", index)
    )}°C`,
    `🌧️ Total precipitation: ${formatNumber(
      getDailyValue(daily, "precipitation_sum", index)
    )} mm`,
    `💨 Maximum wind speed: ${formatNumber(
      getDailyValue(daily, "wind_speed_10m_max", index)
    )} km/h`,
  ];

  const hourlyLines = formatHourlyWeather(
    weather,
    targetDate
  );

  if (hourlyLines.length > 0) {
    lines.push(
      "",
      "**Hourly historical readings**",
      ...hourlyLines
    );
  }

  lines.push(
    "",
    "_Yeh historical archive data hai, live observation nahi. Purane records ki availability location aur date par depend karti hai._",
    "",
    "_Source: Open-Meteo Historical Weather API._"
  );

  return lines.join("\n");
}

function formatLiveWeatherReply(weather) {
  if (weather?.mode === "historical") {
    return formatHistoricalWeatherReply(weather);
  }

  if (weather?.mode === "forecast") {
    return formatForecastWeatherReply(weather);
  }

  return formatCurrentWeatherReply(weather);
}

// ============================================================
// AGENT ASSISTANT CORE
// ============================================================

class AgentAssistantCore {
  constructor(options = {}) {
    this.name =
      "ALEX Agent Assistant Core";

    this.version =
      VERSION;

    this.conversation =
      options.conversation ||
      getAgentConversationGateway();

    this.goalRouter =
      options.goalRouter ||
      getAgentGoalRouter();

    this.capabilityHub =
      options.capabilityHub ||
      getAgentCapabilityHub();

    this.stats = {
      total: 0,
      messages: 0,
      chat: 0,
      memory: 0,
      tools: 0,
      research: 0,
      autonomous: 0,
      clarification: 0,
      failures: 0,
      confirmations: 0,
    };
  }

  // ==========================================================
  // MAIN ASSISTANT ENTRY
  // ==========================================================

  async ask({
    ownerId = null,
    ownerKey = null,
    sessionId = null,
    message = "",
    context = {},
    execute = true,
    confirmed = false,
    confirmationReason = "",
    useBrain = true,
  } = {}) {
    this.stats.total += 1;
    this.stats.messages += 1;

    const text =
      stringValue(message);

    const safeContext =
      objectValue(context);

    const resolvedSession =
      normalizeSessionId(sessionId);

    // --------------------------------------------------------
    // EMPTY MESSAGE
    // --------------------------------------------------------

    if (!text) {
      this.stats.clarification += 1;

      return {
        success: true,
        status: STATUS.NEEDS_CLARIFICATION,
        route: ROUTES.CLARIFICATION,
        message:
          "ALEX ko message nahi mila. Batao kya karna hai.",
        sessionId: resolvedSession,
      };
    }

    // --------------------------------------------------------
    // WEATHER: CURRENT, FORECAST, HISTORICAL
    // Read-only information; no owner action is performed.
    // --------------------------------------------------------

    if (isWeatherRequest(text)) {
      const location =
        extractWeatherLocation(text);

      if (!location) {
        this.stats.clarification += 1;

        return {
          success: true,
          status: STATUS.NEEDS_CLARIFICATION,
          route: ROUTES.CLARIFICATION,
          sessionId: resolvedSession,
          reply:
            "Kis city ka weather chahiye? City ka naam batao, jaise: Bhiwani ka aaj ka weather, kal ka forecast, agle 7 din ka forecast, ya 10 din pehle ka weather.",
          message:
            "Please provide a city or location for the weather report.",
        };
      }

      const weatherRequest =
        parseWeatherRequest(text);

      try {
        const weather =
          await fetchLiveWeather(
            location,
            weatherRequest
          );

        const reply =
          formatLiveWeatherReply(weather);

        const resultType =
          weather.mode === "historical"
            ? "historical_weather"
            : weather.mode === "forecast"
              ? "weather_forecast"
              : "live_weather";

        const weatherResult = {
          success: true,
          status: STATUS.COMPLETED,
          route: ROUTES.CHAT,
          sessionId: resolvedSession,
          reply,
          message: reply,
          result: {
            type: resultType,
            provider: "Open-Meteo",
            data: weather,
          },
        };

        this._recordResult(weatherResult);

        return weatherResult;
      } catch (error) {
        this.stats.failures += 1;

        console.error(
          "[ALEX] Weather request failed:",
          error?.message || error
        );

        const isHistorical =
          weatherRequest.mode === "historical";

        const failureReply = isHistorical
          ? "ALEX historical weather data fetch nahi kar paaya. Is date ka archive data unavailable ho sakta hai, ya weather service/network mein problem ho sakti hai. Date aur city check karke dobara try karo."
          : "ALEX weather data fetch nahi kar paaya. Network ya weather service temporarily unavailable ho sakti hai. Thodi der baad dobara try karo.";

        return {
          success: false,
          status: STATUS.FAILED,
          route: ROUTES.CHAT,
          sessionId: resolvedSession,
          reply: failureReply,
          message:
            "Weather data could not be fetched.",
          error: getErrorMessage(error),
        };
      }
    }

    // --------------------------------------------------------
    // ACCESS CONTEXT
    // --------------------------------------------------------

    const accessMode =
      getAccessMode(safeContext);

    // --------------------------------------------------------
    // BUILD SAFE CONTEXT
    // --------------------------------------------------------

    const assistantContext = {
      ...safeContext,

      accessMode,

      isOwner:
        isOwnerContext(safeContext),

      sessionId:
        resolvedSession,

      assistantVersion:
        this.version,
    };

    /*
     * ConversationGateway is the primary path.
     *
     * USER
     *   ↓
     * CORE
     *   ↓
     * GATEWAY
     *   ↓
     * GOAL ROUTER
     */

    if (
      hasMethod(
        this.conversation,
        "handleMessage"
      )
    ) {
      try {
        const result =
          await this.conversation.handleMessage({
            ownerId,
            ownerKey,

            sessionId:
              resolvedSession,

            message:
              text,

            context:
              assistantContext,

            execute:
              execute !== false,

            confirmed:
              confirmed === true,

            confirmationReason:
              stringValue(
                confirmationReason
              ),

            useBrain:
              useBrain !== false,
          });

        this._recordResult(result);

        return {
          success:
            result?.success !== false,

          status:
            result?.status ||
            STATUS.COMPLETED,

          route:
            result?.route ||
            ROUTES.CHAT,

          sessionId:
            result?.sessionId ||
            resolvedSession,

          taskId:
            result?.taskId ||
            result?.result?.taskId ||
            null,

          reply:
            result?.reply ||
            null,

          message:
            result?.message ||
            null,

          result:
            result || null,

          requiresConfirmation:
            result?.requiresConfirmation === true,

          tool:
            result?.tool ||
            null,

          error:
            result?.error ||
            null,
        };
      } catch (error) {
        this.stats.failures += 1;

        console.error(
          "[ALEX] Conversation gateway failed:",
          error?.message || error
        );

        return {
          success: false,
          status: STATUS.FAILED,
          route: ROUTES.UNKNOWN,
          sessionId: resolvedSession,
          error: getErrorMessage(error),
        };
      }
    }

    // --------------------------------------------------------
    // SAFETY FALLBACK
    // --------------------------------------------------------

    this.stats.failures += 1;

    return {
      success: false,
      status: STATUS.UNAVAILABLE,
      route: ROUTES.UNKNOWN,
      sessionId: resolvedSession,
      error:
        "ALEX conversation gateway is unavailable.",
    };
  }

  // ==========================================================
  // PLAN ONLY
  // ==========================================================

  async plan({
    ownerId = null,
    ownerKey = null,
    sessionId = null,
    message = "",
    context = {},
  } = {}) {
    const text =
      stringValue(message);

    if (!text) {
      return {
        success: false,
        status: STATUS.NEEDS_CLARIFICATION,
        route: ROUTES.CLARIFICATION,
        error: "Message is required.",
      };
    }

    if (
      !hasMethod(
        this.goalRouter,
        "route"
      )
    ) {
      return {
        success: false,
        status: STATUS.UNAVAILABLE,
        error:
          "AgentGoalRouter is unavailable.",
      };
    }

    const resolvedSession =
      normalizeSessionId(sessionId);

    try {
      const result =
        await this.goalRouter.route({
          ownerId,
          ownerKey,

          sessionId:
            resolvedSession,

          message:
            text,

          context:
            objectValue(context),

          execute: false,
        });

      return {
        success:
          result?.success !== false,

        status:
          result?.status ||
          STATUS.PLANNED,

        route:
          result?.route ||
          ROUTES.UNKNOWN,

        sessionId:
          result?.sessionId ||
          resolvedSession,

        intent:
          result?.intent ||
          null,

        goal:
          result?.intent?.goal ||
          result?.goal ||
          text,

        tool:
          result?.tool ||
          null,

        args:
          result?.args ||
          null,

        result:
          result || null,
      };
    } catch (error) {
      this.stats.failures += 1;

      return {
        success: false,
        status: STATUS.FAILED,
        error: getErrorMessage(error),
      };
    }
  }

  // ==========================================================
  // INSPECT REQUEST
  // ==========================================================

  async inspect({
    message = "",
    context = {},
  } = {}) {
    const text =
      stringValue(message);

    if (!text) {
      return {
        success: false,
        status: STATUS.NEEDS_CLARIFICATION,
        error: "Message is required.",
      };
    }

    const safeContext =
      objectValue(context);

    if (
      hasMethod(
        this.goalRouter,
        "inspect"
      )
    ) {
      try {
        return await this.goalRouter.inspect({
          message: text,

          context: {
            ...safeContext,

            accessMode:
              getAccessMode(safeContext),

            isOwner:
              isOwnerContext(safeContext),
          },
        });
      } catch (error) {
        this.stats.failures += 1;

        return {
          success: false,
          status: STATUS.FAILED,
          error: getErrorMessage(error),
        };
      }
    }

    return this.plan({
      message: text,
      context: safeContext,
    });
  }

  // ==========================================================
  // DIRECT RESEARCH
  // ==========================================================

  async research({
    question = "",
    urls = [],
    discover = false,
    options = {},
  } = {}) {
    if (
      !hasMethod(
        this.capabilityHub,
        "researchWeb"
      )
    ) {
      return {
        success: false,
        status: STATUS.UNAVAILABLE,
        route: ROUTES.RESEARCH,
        error:
          "Research capability is unavailable.",
      };
    }

    const normalizedQuestion =
      stringValue(question);

    if (
      !normalizedQuestion &&
      (!Array.isArray(urls) ||
        urls.length === 0)
    ) {
      return {
        success: false,
        status: STATUS.NEEDS_CLARIFICATION,
        route: ROUTES.RESEARCH,
        error:
          "Research question or URL is required.",
      };
    }

    try {
      const result =
        await this.capabilityHub.researchWeb({
          question:
            normalizedQuestion,

          urls:
            Array.isArray(urls)
              ? urls
              : [],

          discover:
            discover === true,

          options:
            objectValue(options),
        });

      this._recordResult(result);

      return result;
    } catch (error) {
      this.stats.failures += 1;

      return {
        success: false,
        status: STATUS.FAILED,
        route: ROUTES.RESEARCH,
        error: getErrorMessage(error),
      };
    }
  }

  // ==========================================================
  // DIRECT AUTONOMOUS TASK
  // ==========================================================

  async runTask({
    goal = "",
    ownerId = null,
    sessionId = null,
    metadata = {},
    confirmations = {},
    stopOnFailure = true,
  } = {}) {
    if (
      !hasMethod(
        this.capabilityHub,
        "runAutonomous"
      )
    ) {
      return {
        success: false,
        status: STATUS.UNAVAILABLE,
        route: ROUTES.AUTONOMOUS,
        error:
          "Autonomous capability is unavailable.",
      };
    }

    const normalizedGoal =
      stringValue(goal);

    if (!normalizedGoal) {
      return {
        success: false,
        status: STATUS.NEEDS_CLARIFICATION,
        route: ROUTES.AUTONOMOUS,
        error:
          "Autonomous task goal is required.",
      };
    }

    try {
      const result =
        await this.capabilityHub.runAutonomous({
          goal: normalizedGoal,
          ownerId,

          sessionId:
            normalizeSessionId(sessionId),

          metadata:
            objectValue(metadata),

          confirmations:
            objectValue(confirmations),

          stopOnFailure:
            stopOnFailure !== false,
        });

      this._recordResult(result);

      return result;
    } catch (error) {
      this.stats.failures += 1;

      return {
        success: false,
        status: STATUS.FAILED,
        route: ROUTES.AUTONOMOUS,
        error: getErrorMessage(error),
      };
    }
  }

  // ==========================================================
  // DIRECT COMPUTER ACTION
  // ==========================================================

  async computer({
    ownerId = null,
    sessionId = null,
    goal = "",
    agentToken = "",
    tool = "",
    args = {},
    confirmed = false,
    confirmationReason = "",
    metadata = {},
  } = {}) {
    if (
      !hasMethod(
        this.capabilityHub,
        "executeComputer"
      )
    ) {
      return {
        success: false,
        status: STATUS.UNAVAILABLE,
        route: ROUTES.TOOL,
        error:
          "Computer capability is unavailable.",
      };
    }

    const normalizedTool =
      stringValue(tool);

    if (!normalizedTool) {
      return {
        success: false,
        status: STATUS.NEEDS_CLARIFICATION,
        route: ROUTES.TOOL,
        error:
          "Computer tool is required.",
      };
    }

    try {
      const result =
        await this.capabilityHub.executeComputer({
          ownerId,

          sessionId:
            normalizeSessionId(sessionId),

          goal:
            stringValue(goal),

          agentToken:
            stringValue(agentToken),

          tool:
            normalizedTool,

          args:
            objectValue(args),

          confirmed:
            confirmed === true,

          confirmationReason:
            stringValue(confirmationReason),

          metadata:
            objectValue(metadata),
        });

      this._recordResult(result);

      return result;
    } catch (error) {
      this.stats.failures += 1;

      return {
        success: false,
        status: STATUS.FAILED,
        route: ROUTES.TOOL,
        error: getErrorMessage(error),
      };
    }
  }

  // ==========================================================
  // CAPABILITY DISCOVERY
  // ==========================================================

  getCapabilities() {
    if (
      hasMethod(
        this.capabilityHub,
        "getCapabilities"
      )
    ) {
      try {
        return this.capabilityHub
          .getCapabilities();
      } catch (error) {
        console.warn(
          "[ALEX] Capability discovery failed:",
          error?.message || error
        );

        return [];
      }
    }

    return [];
  }

  // ==========================================================
  // HEALTH
  // ==========================================================

  health() {
    const capabilities =
      this.getCapabilities();

    const available =
      capabilities.filter(
        (item) =>
          item?.available === true
      ).length;

    let status = "unavailable";

    if (
      capabilities.length > 0 &&
      available === capabilities.length
    ) {
      status = "healthy";
    } else if (available > 0) {
      status = "degraded";
    }

    return {
      success: true,
      status,
      name: this.name,
      version: this.version,
      capabilities,
      availableCapabilities: available,
      totalCapabilities: capabilities.length,
      stats: this.getStats(),
      timestamp: new Date().toISOString(),
    };
  }

  // ==========================================================
  // STATS
  // ==========================================================

  _recordResult(result) {
    const route =
      stringValue(result?.route).toLowerCase();

    switch (route) {
      case ROUTES.CHAT:
        this.stats.chat += 1;
        break;

      case ROUTES.MEMORY:
        this.stats.memory += 1;
        break;

      case ROUTES.TOOL:
        this.stats.tools += 1;
        break;

      case ROUTES.RESEARCH:
        this.stats.research += 1;
        break;

      case ROUTES.AUTONOMOUS:
        this.stats.autonomous += 1;
        break;

      case ROUTES.CLARIFICATION:
        this.stats.clarification += 1;
        break;

      default:
        break;
    }

    if (
      result?.status ===
      STATUS.NEEDS_CONFIRMATION
    ) {
      this.stats.confirmations += 1;
    }

    if (result?.success === false) {
      this.stats.failures += 1;
    }
  }

  getStats() {
    return {
      ...this.stats,
      version: this.version,
    };
  }

  resetStats() {
    this.stats = {
      total: 0,
      messages: 0,
      chat: 0,
      memory: 0,
      tools: 0,
      research: 0,
      autonomous: 0,
      clarification: 0,
      failures: 0,
      confirmations: 0,
    };

    return this.getStats();
  }

  // ==========================================================
  // INFO
  // ==========================================================

  getInfo() {
    return {
      success: true,
      name: this.name,
      version: this.version,

      architecture: {
        conversation: Boolean(this.conversation),
        goalRouter: Boolean(this.goalRouter),
        capabilityHub: Boolean(this.capabilityHub),
      },

      routes: {
        ...ROUTES,
      },

      capabilities:
        this.getCapabilities(),

      stats:
        this.getStats(),

      timestamp:
        new Date().toISOString(),
    };
  }
}

// ============================================================
// SINGLETON
// ============================================================

let singleton = null;

function createAgentAssistantCore(options = {}) {
  return new AgentAssistantCore(options);
}

function getAgentAssistantCore(options = {}) {
  if (!singleton) {
    singleton =
      createAgentAssistantCore(options);
  }

  return singleton;
}

function resetAgentAssistantCore() {
  singleton = null;
}

function isAgentAssistantCore(value) {
  return Boolean(
    value &&
    typeof value.ask === "function" &&
    typeof value.plan === "function" &&
    typeof value.inspect === "function"
  );
}

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
  VERSION,
  STATUS,
  ROUTES,
  AgentAssistantCore,
  createAgentAssistantCore,
  getAgentAssistantCore,
  resetAgentAssistantCore,
  isAgentAssistantCore,
};
