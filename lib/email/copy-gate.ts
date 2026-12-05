// The copy gate: one pure function that says whether an email reads like a person.
//
// The owner's complaint was not about the palette. It was that the messages read
// as generated: a headline nobody would say out loud, an exclamation mark where a
// fact should be, "unlock", "seamless", "we're excited". Those are checkable
// properties, so they are checked, for every template, in
// lib/email/copy-gate.test.ts and again over every rendered template in
// emails/templates.test.ts.
//
// What this can see: length, punctuation, case, and a list of phrases. What it
// cannot see: whether the sentence is true or whether it is the right sentence.
// That is what docs/email-copy.md is for: the owner reads every line in one place
// before it ships.
//
// Nothing here imports React or touches the network. The helpers that pull a
// preheader or the visible words out of rendered HTML live here too, so the test
// and the gate cannot disagree about what "the visible text" is.

import { LEGAL } from "@/lib/site-config"

/** A subject a phone shows in full, in the inbox list where it is read. */
export const SUBJECT_LIMIT = 60

/** A preheader a client shows beside the subject without cutting it. */
export const PREHEADER_LIMIT = 90

/**
 * Words that make a message sound like a landing page.
 *
 * Matched case-insensitively as substrings, so "unlocked" and "Unlock your" are
 * both caught. "journey" is here because it is the word that turns a receipt into
 * a brand story; a travel product would need a different list, and this is not one.
 */
export const BANNED_PHRASES: readonly string[] = [
  "buckle up",
  "dive in",
  "dive into",
  "delve",
  "game-changer",
  "game changer",
  "unleash",
  "get ready",
  "without further ado",
  "you won't believe",
  "you won’t believe",
  "must-see",
  "hold on to your",
  "brace yourself",
  "stay tuned",
  "we're excited",
  "we are thrilled",
  "exciting news",
  "great news",
  "unlock",
  "empower",
  "elevate",
  "seamless",
  "supercharge",
  "journey",
  "hi there",
  "dear valued",
  "please be advised",
  "kindly",
  "do not hesitate",
]

/**
 * Words in capitals that are allowed to be in capitals.
 *
 * Acronyms a reader knows (VAT, NGN, PDF), the order-number prefix this product
 * prints (AFV), and the words of the registered company name, which come from
 * lib/site-config.ts: a legal identity line is a fact, not shouting.
 */
export const ALL_CAPS_ALLOWLIST: readonly string[] = [
  "VAT",
  "AFV",
  "NGN",
  "PDF",
  "JPEG",
  "PNG",
  "FAQ",
  "API",
  "RC",
  "ID",
  "URL",
  ...LEGAL.entityName.split(/\s+/).filter((word) => word !== ""),
]

/** One thing wrong with one piece of copy. */
export interface CopyIssue {
  /** Which rule failed, in a few words: "subject too long". */
  rule: string
  /** The offending text, cut short for a test message. */
  excerpt: string
}

/** The four pieces of copy a message is judged on. */
export interface CopyInput {
  subject: string
  preheader: string
  /** The words a reader sees, in reading order, without markup. */
  visibleText: string
  /** The plain-text part, which carries the same words and links. */
  plainText: string
}

/** Every emoji, roughly: the pictographs and the modifiers that follow them. */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u

/** An em dash, the punctuation a machine reaches for when it has nothing to say. */
const EM_DASH = /\u2014/

/** Two or more capital letters with no lowercase between them. */
const ALL_CAPS_TOKEN = /^[A-Z]{2,}$/

function excerpt(value: string, limit = 60): string {
  const flat = value.replace(/\s+/g, " ").trim()

  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1)}…`
}

/** Banned phrases present in a piece of text, in the order they appear. */
export function bannedPhrasesIn(text: string): string[] {
  const lower = text.toLowerCase()

  return BANNED_PHRASES.filter((phrase) => lower.includes(phrase))
}

/** Capitalised words that are not in the allowlist, without duplicates. */
export function shoutingWords(text: string): string[] {
  const allowed = new Set(ALL_CAPS_ALLOWLIST)
  const words = text.split(/[^A-Za-z]+/).filter((token) => ALL_CAPS_TOKEN.test(token))

  return [...new Set(words)].filter((word) => !allowed.has(word))
}

/**
 * Everything wrong with one message's copy.
 *
 * An empty array is a message that passes. Every rule is reported, not just the
 * first, because a template being rewritten usually has three problems and fixing
 * them one test run at a time is a waste of an afternoon.
 */
export function checkCopy(input: CopyInput): CopyIssue[] {
  const issues: CopyIssue[] = []
  const subject = input.subject.trim()
  const preheader = input.preheader.trim()

  if (subject === "") {
    issues.push({ rule: "subject is empty", excerpt: "" })
  } else if (subject.length > SUBJECT_LIMIT) {
    issues.push({ rule: `subject over ${SUBJECT_LIMIT} characters`, excerpt: excerpt(subject) })
  }

  if (preheader === "") {
    issues.push({ rule: "preheader is empty", excerpt: "" })
  } else if (preheader.length > PREHEADER_LIMIT) {
    issues.push({ rule: `preheader over ${PREHEADER_LIMIT} characters`, excerpt: excerpt(preheader) })
  }

  if (subject.includes("!")) {
    issues.push({ rule: "exclamation mark in subject", excerpt: excerpt(subject) })
  }

  for (const [label, text] of [
    ["subject", subject],
    ["preheader", preheader],
    ["visible text", input.visibleText],
    ["plain text", input.plainText],
  ] as const) {
    if (EM_DASH.test(text)) {
      issues.push({ rule: `em dash in ${label}`, excerpt: excerpt(text) })
    }

    if (EMOJI.test(text)) {
      issues.push({ rule: `emoji in ${label}`, excerpt: excerpt(text) })
    }

    for (const phrase of bannedPhrasesIn(text)) {
      issues.push({ rule: `banned phrase "${phrase}" in ${label}`, excerpt: excerpt(text) })
    }

    for (const word of shoutingWords(text)) {
      issues.push({ rule: `all-caps word "${word}" in ${label}`, excerpt: excerpt(text) })
    }
  }

  return issues
}

/**
 * The preheader of a rendered message: the hidden line at the top of the body.
 *
 * React writes the div with `display:none` first in its style, which is the one
 * thing this reads. The attribute is `data-skip-in-text`, so the converter leaves
 * it out of the plain-text part.
 */
export function preheaderFromHtml(html: string): string {
  const match = /<div style="display:none[^"]*"[^>]*data-skip-in-text="true"[^>]*>([^<]*)</.exec(html)

  return decodeEntities(match?.[1] ?? "").trim()
}

/** The words a reader sees: the markup removed, entities decoded, whitespace flat. */
export function visibleTextFromHtml(html: string): string {
  const withoutHead = html.replace(/<head[\s\S]*?<\/head>/i, " ")
  const withoutStyle = withoutHead.replace(/<style[\s\S]*?<\/style>/gi, " ")
  const withoutComments = withoutStyle.replace(/<!--[\s\S]*?-->/g, " ")
  const withoutHidden = withoutComments.replace(
    /<div style="display:none[^"]*"[^>]*>[\s\S]*?<\/div>/gi,
    " ",
  )
  const spaced = withoutHidden.replace(/<(br|p|div|tr|h1|h2|h3|li)\b[^>]*>/gi, " $&")
  const text = spaced.replace(/<[^>]+>/g, " ")

  return decodeEntities(text).replace(/\s+/g, " ").trim()
}

/** The five entities React writes, plus the numeric ones a text may carry. */
function decodeEntities(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
}
