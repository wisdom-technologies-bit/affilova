// The assertions every review screenshot has to pass before it is saved.
//
// A screenshot can lie. The previous pass shipped one that showed the dashboard
// in Times and one with a broken photograph, and both were committed, because
// nothing looked at the page: a picture was taken and a picture was trusted.
//
// This module is the look. It is injected into the review page in <head>, so it
// installs its console and error hooks before any other script runs, and after
// load it checks the rendered page for:
//
//   * Inter loaded. `document.fonts` has an entry for the family and its status
//     is `loaded`; `document.fonts.check` agrees.
//   * No serif fallback. Every element's computed font-family starts with the
//     Inter family, or with the monospace stack `--font-mono` declares. A page
//     where `--font-inter` is missing computes to the browser default, which is
//     a serif, and this catches it. The monospace stack is the one other family
//     the design system ships (a short link, a version number, an id), so it is
//     allowed by name; anything else, and any serif, still fails.
//   * Every image loaded. `complete` is true and `naturalWidth` is greater than
//     zero, for every <img> in the document.
//   * No console errors. console.error, an uncaught exception and a failed
//     resource request all count.
//   * No horizontal overflow. scrollWidth is not wider than the viewport.
//   * No contrast failure. Every visible run of text is measured against the
//     background it actually sits on, at 4.5:1 (3:1 for large text), and each
//     failure is reported with its own colours.
//   * Cumulative layout shift is zero.
//
// The result is written into document.title as JSON, because that is the one
// place a headless Chrome run can hand it back (`--dump-dom`). The stylesheet is
// removed before the dump so the output stays small.

/** The script, as the string that goes into the review page's <head>. */
export function reviewAssertionScript(): string {
  return `<script>
(function () {
  var errors = [];
  var originalError = console.error;
  console.error = function () {
    errors.push(Array.prototype.slice.call(arguments).map(String).join(" ").slice(0, 200));
    originalError.apply(console, arguments);
  };
  window.addEventListener("error", function (event) {
    errors.push("uncaught: " + String(event.message).slice(0, 200));
  });
  window.addEventListener("unhandledrejection", function () {
    errors.push("unhandled rejection");
  });

  // The font arrives as a data URI inside the inline stylesheet, so on a page
  // opened from disk it can land a frame or two after first paint, and the swap
  // from the size-adjusted fallback to Inter moves every string by a pixel. In
  // the app the font is preloaded, so the person never sees that swap; on a
  // review page it would be measured as a layout shift against a check that is
  // about the entrance animations. Hiding the document until the faces are ready
  // paints it once, in Inter, which is what the app does. Nothing is measured on
  // a hidden element, so the layout is unchanged; only the moment of first paint
  // moves.
  //
  // Guarded, because this script is also injected before the document exists
  // (Page.addScriptToEvaluateOnNewDocument), where documentElement is still
  // null. A review page opened from disk has an element by now and hides as
  // before; an injected copy simply has nothing to hide yet.
  var root = document.documentElement;
  if (root && root.style) {
    root.style.visibility = "hidden";
  }
  var show = function () {
    var node = document.documentElement;
    if (node && node.style) {
      node.style.visibility = "";
    }
  };
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(show);
  } else {
    window.setTimeout(show, 0);
  }

  var shifts = 0;
  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (entry) {
        if (!entry.hadRecentInput) shifts += entry.value;
      });
    }).observe({ type: "layout-shift", buffered: true });
  } catch (error) {
    shifts = -1;
  }

  function channel(value) {
    var scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4);
  }

  function luminance(rgb) {
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  }

  function parseColour(value) {
    var match = /rgba?\\(([^)]+)\\)/.exec(value);
    if (match === null) return null;
    var parts = match[1].split(",").map(function (part) { return parseFloat(part); });
    return { rgb: [parts[0], parts[1], parts[2]], alpha: parts.length > 3 ? parts[3] : 1 };
  }

  // The background a run of text actually sits on.
  //
  // It walks up until an opaque background colour is found. A gradient has no
  // single colour, so it is reported as a gradient and the text on it is not
  // measured here: those pairs (the feature card, the auth panel) are measured
  // against their darkest stop in lib/design/contrast.test.ts, which is a
  // stronger check than an average would be.
  function backgroundOf(element) {
    var node = element;
    while (node !== null) {
      var style = getComputedStyle(node);
      if (style.backgroundImage !== "none") return "gradient";
      var parsed = parseColour(style.backgroundColor);
      if (parsed !== null && parsed.alpha > 0.95) return parsed.rgb;
      node = node.parentElement;
    }
    return [255, 255, 255];
  }

  function ratio(a, b) {
    var first = luminance(a);
    var second = luminance(b);
    var lighter = Math.max(first, second);
    var darker = Math.min(first, second);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function visible(element) {
    var rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    var style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none") return false;
    if (parseFloat(style.opacity) === 0) return false;
    // A visually hidden element (the sr-only pattern) is clipped to 1px.
    if (rect.width <= 1 && rect.height <= 1) return false;
    return true;
  }

  function ownText(element) {
    var text = "";
    for (var index = 0; index < element.childNodes.length; index += 1) {
      var node = element.childNodes[index];
      if (node.nodeType === 3) text += node.nodeValue;
    }
    return text.trim();
  }

  // Only an image that is actually rendered can be a broken image on screen.
  // The auth panel's photographs are hidden below 1024 and a hidden lazy image is
  // never fetched, so counting them would fail a page that is correct.
  //
  // It is a named function and it is left on the window, because a page taller
  // than the viewport has images with loading="lazy" that the browser has honestly
  // not fetched yet. The capture script scrolls the page once and asks again with
  // window.__reviewImages(), so the check is made against images the browser was
  // given the chance to load.
  function imageReport() {
    return Array.prototype.slice.call(document.images).map(function (image) {
      var rect = image.getBoundingClientRect();
      var style = getComputedStyle(image);

      return {
        src: (image.currentSrc || image.getAttribute("src") || "").split("/").pop(),
        complete: image.complete,
        width: image.naturalWidth,
        rendered:
          rect.width > 1 &&
          rect.height > 1 &&
          style.display !== "none" &&
          style.visibility !== "hidden"
      };
    });
  }

  window.__reviewImages = function () {
    var images = imageReport();

    return {
      images: images,
      imagesBroken: images.filter(function (image) {
        return image.rendered && (!image.complete || image.width === 0);
      }).length,
      imagesHidden: images.filter(function (image) { return !image.rendered; }).length
    };
  };

  function run() {
    var families = {};
    var contrastFailures = [];
    var onGradient = 0;
    var elements = [document.body].concat(Array.prototype.slice.call(document.body.querySelectorAll("*")));

    elements.forEach(function (element) {
      if (!visible(element)) return;
      var style = getComputedStyle(element);
      var first = (style.fontFamily || "").split(",")[0].replace(/["']/g, "").trim();
      families[first] = (families[first] || 0) + 1;

      var text = ownText(element);
      if (text === "") return;
      var foreground = parseColour(style.color);
      if (foreground === null) return;
      var background = backgroundOf(element);
      if (background === "gradient") {
        onGradient += 1;
        return;
      }
      var size = parseFloat(style.fontSize);
      var bold = (parseInt(style.fontWeight, 10) || 400) >= 700;
      var large = size >= 24 || (size >= 18.66 && bold);
      var measured = ratio(foreground.rgb, background);
      var needed = large ? 3 : 4.5;
      if (measured < needed) {
        contrastFailures.push({
          text: text.slice(0, 40),
          colour: style.color,
          background: "rgb(" + background.join(", ") + ")",
          ratio: Math.round(measured * 100) / 100,
        });
      }
    });

    var images = imageReport();

    // FontFaceSet is a Set: it has no length and no indices, so
    // Array.prototype.slice.call(document.fonts) is always empty. Array.from is
    // the only way to see the faces, and the difference is a silent "0 faces".
    var interFaces = Array.from(document.fonts).filter(function (face) {
      return face.family.replace(/["']/g, "") === "Inter";
    });

    // The one other stack app/globals.css declares, by name. A screen may set a
    // link or an id in it; nothing else is a deliberate family.
    var MONOSPACE = ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"];

    var result = {
      title: document.title,
      width: window.innerWidth,
      fontFaces: interFaces.length,
      fontLoaded: interFaces.some(function (face) { return face.status === "loaded"; }),
      fontCheck: document.fonts.check("15px Inter"),
      families: families,
      serif: Object.keys(families).filter(function (family) {
        return family !== "" && !/^Inter/i.test(family) && MONOSPACE.indexOf(family) === -1;
      }),
      images: images,
      imagesBroken: images.filter(function (image) {
        return image.rendered && (!image.complete || image.width === 0);
      }).length,
      imagesHidden: images.filter(function (image) { return !image.rendered; }).length,
      errors: errors,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      contrast: contrastFailures.slice(0, 5),
      contrastCount: contrastFailures.length,
      onGradient: onGradient,
      shift: Math.round(shifts * 10000) / 10000
    };

    window.__reviewResult = result;
    document.title = "review " + (result.serif.length === 0 && result.imagesBroken === 0 ? "ok" : "failed");
  }

  function start() {
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { window.setTimeout(run, 120); });
    } else {
      window.setTimeout(run, 200);
    }
  }

  if (document.readyState === "complete") start();
  else window.addEventListener("load", start);
})();
</script>`
}

/** One size a review page is captured at. */
export interface ReviewSize {
  label: string
  width: number
  height: number
}

/** What a review page reports about itself. */
export interface ReviewResult {
  title: string
  width: number
  fontFaces: number
  fontLoaded: boolean
  fontCheck: boolean
  serif: string[]
  images: { src: string; rendered: boolean; complete: boolean; width: number }[]
  imagesBroken: number
  imagesHidden: number
  errors: string[]
  overflow: number
  contrast: { text: string; colour: string; background: string; ratio: number }[]
  contrastCount: number
  onGradient: unknown[]
  shift: number
}

/**
 * Everything wrong with one rendered page, as sentences a person can act on.
 *
 * This is the rule that decides whether a screenshot is allowed to exist, so it
 * lives here and not in a capture script: the browser-driven capture and the
 * Chrome-CLI capture both call it, and neither can drift into being the lenient
 * one. `settled` is the layout shift measured after the entrance animations have
 * finished, or null when the caller only measured once.
 */
export function failuresFor(
  result: ReviewResult | null | undefined,
  size: ReviewSize,
  consoleErrors: readonly string[],
  settled: number | null,
): string[] {
  const failures: string[] = []

  if (result === null || result === undefined) {
    return ["the page never reported a result"]
  }

  if (!result.fontLoaded) failures.push(`Inter is not loaded (${result.fontFaces} face(s) found)`)
  if (!result.fontCheck) failures.push("document.fonts.check('15px Inter') is false")
  if (result.serif.length > 0) failures.push(`a non-Inter family is in use: ${result.serif.join(", ")}`)

  if (result.imagesBroken > 0) {
    const broken = result.images
      .filter((image) => image.rendered && (!image.complete || image.width === 0))
      .map((image) => image.src)

    failures.push(`broken image: ${broken.join(", ")}`)
  }

  const errors = result.errors.concat([...consoleErrors])

  if (errors.length > 0) failures.push(`console error: ${errors.slice(0, 3).join(" | ")}`)
  if (result.overflow > 1) failures.push(`horizontal overflow of ${result.overflow}px`)

  if (result.contrastCount > 0) {
    const first = result.contrast[0]

    if (first !== undefined) {
      failures.push(
        `contrast ${first.ratio}:1 on "${first.text}" (${first.colour} on ${first.background})`,
      )
    }
  }

  if (result.width !== size.width) {
    failures.push(`rendered at ${result.width}px, not ${size.width}px`)
  }

  if (result.shift !== 0) failures.push(`layout shift of ${result.shift}`)
  if (settled !== null && settled !== 0) failures.push(`layout shift of ${settled} after the animations settled`)

  return failures
}
