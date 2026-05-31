/**
 * True Rating — Universal content script
 * Supports: Amazon, Flipkart, Myntra, Snapdeal, Nykaa, Meesho, AJIO
 *
 * CALCULATION ENGINE (same for every platform):
 *   1. Negativity-adjusted mean  — 1★ × 2.0, 2★ × 1.5, rest × 1.0
 *   2. Satisfaction rate         — % of 4★ + 5★ reviews
 *   3. Wilson Score lower bound  — 95% confidence floor on satisfaction rate
 *
 * Each platform has its own EXTRACTOR that reads the page DOM and
 * returns { rating, count, dist } where dist = [p5, p4, p3, p2, p1].
 * dist values can be counts OR percentages — both are normalised before calc.
 */

(function () {
  'use strict';

  const WIDGET_ID = 'tr-widget';
  const Z_95 = 1.96;

  // ─── Generic helpers ──────────────────────────────────────────────────────────

  function toNum(text) {
    return parseFloat((text || '').replace(/[^\d.]/g, '')) || 0;
  }

  function toInt(text) {
    return parseInt((text || '').replace(/[^0-9]/g, ''), 10) || 0;
  }

  function fmt(n) { return n.toFixed(2); }

  /** Normalise an array of 5 raw values (counts or pcts) to percentages [p5..p1] */
  function normaliseDist(values) {
    if (!values || values.length !== 5) return null;
    const total = values.reduce((a, b) => a + b, 0);
    if (total === 0) return null;
    // If values already sum near 100 they're already percentages
    const scale = total > 200 ? total / 100 : 1;
    return values.map(v => Math.round(v / scale));
  }

  // ─── Platform registry ────────────────────────────────────────────────────────

  const PLATFORMS = {

    // ── AMAZON ──────────────────────────────────────────────────────────────────
    amazon: {
      test: () => /amazon\./i.test(location.hostname),
      isProductPage: () => /\/(dp|gp\/product|product-reviews)\/[A-Z0-9]{10}/i.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          'span[data-hook="rating-out-of-text"], #acrPopover span.a-icon-alt'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          'span[data-hook="total-review-count"], #acrCustomerReviewText'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();

        return { rating, count, dist };
      },

      _histogram() {
        // Method A: #histogramTable percentage cells
        const table = document.querySelector('#histogramTable, .cr-widget-histogram');
        if (table) {
          const rows = Array.from(table.querySelectorAll('tr'));
          const pcts = [];
          for (const row of rows) {
            const cells = Array.from(row.querySelectorAll('td'));
            for (let i = cells.length - 1; i >= 0; i--) {
              const m = cells[i].textContent.trim().match(/^(\d{1,3})%$/);
              if (m) { pcts.push(parseInt(m[1], 10)); break; }
            }
            if (pcts.length === 5) break;
          }
          if (pcts.length === 5) return pcts;
        }
        // Method B: aria-valuenow meters
        const meters = Array.from(document.querySelectorAll('.a-meter[aria-valuenow]'));
        if (meters.length >= 5) {
          return meters.slice(0, 5).map(m => parseInt(m.getAttribute('aria-valuenow'), 10) || 0);
        }
        return null;
      },

      target: () => document.querySelector(
        '#averageCustomerReviews, div[data-hook="average-star-rating"], #acrpopover'
      ),
    },

    // ── FLIPKART ─────────────────────────────────────────────────────────────────
    flipkart: {
      test: () => /flipkart\.com/i.test(location.hostname),
      isProductPage: () => /\/p\//.test(location.pathname) || /pid=/.test(location.search),

      extract() {
        // Overall rating — Flipkart uses hashed class names so we match broadly
        const ratingEl = document.querySelector(
          '[class*="overallRating"] div, [class*="_1lRcqv"] div, [class*="ipqd2A"]'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        // Review count
        const countEl = document.querySelector(
          '[class*="reviewCount"], [class*="_13vcmD"], [class*="totalCount"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        // Flipkart shows counts (not %) in its bar chart rows
        // Each row: star-label | bar | count-number
        // Look for rows containing a star glyph and a number
        const rows = Array.from(document.querySelectorAll(
          '[class*="ratingHistogram"] [class*="row"], ' +
          '[class*="_3k-BhJ"], [class*="BArk-j"]'
        ));

        const counts = [];
        for (const row of rows) {
          const nums = row.textContent.match(/\d[\d,]*/g);
          if (nums) {
            // Last number in the row is the count
            const last = nums[nums.length - 1];
            counts.push(toInt(last));
          }
          if (counts.length === 5) break;
        }

        if (counts.length === 5) return normaliseDist(counts);

        // Fallback: scrape all numbers near star symbols
        return this._genericFallback();
      },

      _genericFallback() {
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="overallRating"], [class*="_1lRcqv"], [class*="ipqd2A"]'
      ),
    },

    // ── MYNTRA ───────────────────────────────────────────────────────────────────
    myntra: {
      test: () => /myntra\.com/i.test(location.hostname),
      isProductPage: () => /\/buy$/.test(location.pathname) || /\/\d+\/buy/.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          '[class*="overallRating"], [class*="pdp-rating"], .index-overallRating'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          '[class*="ratingsCount"], [class*="totalRatings"], [class*="ratingCount"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        // Myntra shows star breakdown with counts
        const rows = Array.from(document.querySelectorAll(
          '[class*="ratingBreakdown"] [class*="row"], ' +
          '[class*="ratingsBreakdown"] li, ' +
          '[class*="ratingCount"] [class*="item"]'
        ));

        const counts = [];
        for (const row of rows) {
          const nums = row.textContent.match(/\d[\d,]*/g);
          if (nums) {
            counts.push(toInt(nums[nums.length - 1]));
          }
          if (counts.length === 5) break;
        }

        if (counts.length === 5) return normaliseDist(counts);
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="overallRating"], [class*="pdp-rating-summary"], [class*="ratingContainer"]'
      ),
    },

    // ── SNAPDEAL ─────────────────────────────────────────────────────────────────
    snapdeal: {
      test: () => /snapdeal\.com/i.test(location.hostname),
      isProductPage: () => /\/product\//.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          '.star-rating .filled, [class*="averageRating"], #productRating span'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          '[class*="ratingCount"], #ratingCountP, [class*="totalRatings"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        const rows = Array.from(document.querySelectorAll(
          '.rating-histogram tr, [class*="ratingRow"], [class*="histogram"] tr'
        ));
        const vals = [];
        for (const row of rows) {
          const m = row.textContent.match(/(\d{1,3})%/);
          if (m) vals.push(parseInt(m[1], 10));
          if (vals.length === 5) break;
        }
        if (vals.length === 5) return vals;
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="averageRating"], [class*="ratingWrapper"], #ratingsReviews'
      ),
    },

    // ── NYKAA ────────────────────────────────────────────────────────────────────
    nykaa: {
      test: () => /nykaa\.com/i.test(location.hostname),
      isProductPage: () => /\/p\//.test(location.pathname) || /\/buy/.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          '[class*="overall-rating"], [class*="averageRating"], [class*="ratingValue"]'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          '[class*="ratingCount"], [class*="totalRating"], [class*="reviewCount"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        const rows = Array.from(document.querySelectorAll(
          '[class*="ratingBar"], [class*="ratingRow"], [class*="histogram"] [class*="row"]'
        ));
        const counts = [];
        for (const row of rows) {
          const nums = row.textContent.match(/\d[\d,]*/g);
          if (nums) counts.push(toInt(nums[nums.length - 1]));
          if (counts.length === 5) break;
        }
        if (counts.length === 5) return normaliseDist(counts);
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="overall-rating"], [class*="ratingContainer"], [class*="ratingSummary"]'
      ),
    },

    // ── MEESHO ───────────────────────────────────────────────────────────────────
    meesho: {
      test: () => /meesho\.com/i.test(location.hostname),
      isProductPage: () => /\/p\//.test(location.pathname) || /\/product/.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          '[class*="ratingNumber"], [class*="averageRating"], [class*="overallRating"]'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          '[class*="ratingCount"], [class*="totalRating"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        const rows = Array.from(document.querySelectorAll(
          '[class*="ratingRow"], [class*="histogram"] div, [class*="RatingBar"]'
        ));
        const counts = [];
        for (const row of rows) {
          const nums = row.textContent.match(/\d[\d,]*/g);
          if (nums) counts.push(toInt(nums[nums.length - 1]));
          if (counts.length === 5) break;
        }
        if (counts.length === 5) return normaliseDist(counts);
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="overallRating"], [class*="ratingSection"], [class*="ratingSummary"]'
      ),
    },

    // ── AJIO ─────────────────────────────────────────────────────────────────────
    ajio: {
      test: () => /ajio\.com/i.test(location.hostname),
      isProductPage: () => /\/p\//.test(location.pathname),

      extract() {
        const ratingEl = document.querySelector(
          '[class*="prod-rating"], [class*="overall-rating"], [class*="averageRating"]'
        );
        const rating = ratingEl ? toNum(ratingEl.textContent) : null;

        const countEl = document.querySelector(
          '[class*="ratingCount"], [class*="totalRating"]'
        );
        const count = countEl ? toInt(countEl.textContent) : 0;

        const dist = this._histogram();
        return { rating, count, dist };
      },

      _histogram() {
        const rows = Array.from(document.querySelectorAll(
          '[class*="ratingBar"], [class*="histogram"] li'
        ));
        const counts = [];
        for (const row of rows) {
          const nums = row.textContent.match(/\d[\d,]*/g);
          if (nums) counts.push(toInt(nums[nums.length - 1]));
          if (counts.length === 5) break;
        }
        if (counts.length === 5) return normaliseDist(counts);
        return genericHistogramFallback();
      },

      target: () => document.querySelector(
        '[class*="prod-rating"], [class*="ratingContainer"]'
      ),
    },
  };

  // ─── Generic histogram fallback ───────────────────────────────────────────────
  /**
   * Last resort: scan the entire page for any group of 5 numbers that look
   * like a star distribution (near "★" or "star" text, summing to ~100 or
   * representing review counts in descending-ish order).
   */
  function genericHistogramFallback() {
    // Look for elements containing star symbols with nearby numbers
    const starEls = Array.from(document.querySelectorAll('*')).filter(el => {
      const t = el.textContent;
      return (t.includes('★') || t.includes('⭐')) &&
             el.children.length === 0 &&
             /\d/.test(t);
    });

    if (starEls.length >= 5) {
      const vals = starEls.slice(0, 5).map(el => {
        const m = el.textContent.match(/\d[\d,]*/);
        return m ? toInt(m[0]) : 0;
      });
      if (vals.some(v => v > 0)) return normaliseDist(vals);
    }

    // Look for percentage patterns grouped near each other
    const allPctEls = Array.from(document.querySelectorAll('*')).filter(el => {
      return el.children.length === 0 && /^\d{1,3}%$/.test(el.textContent.trim());
    });
    if (allPctEls.length >= 5) {
      return allPctEls.slice(0, 5).map(el => parseInt(el.textContent, 10));
    }

    return null;
  }

  // ─── Detect active platform ───────────────────────────────────────────────────

  function detectPlatform() {
    for (const [name, p] of Object.entries(PLATFORMS)) {
      if (p.test()) return { name, ...p };
    }
    return null;
  }

  // ─── Calculation engine (platform-agnostic) ───────────────────────────────────

  /**
   * Negativity-adjusted mean.
   * Weights: 5★=1.0, 4★=1.0, 3★=1.0, 2★=1.5, 1★=2.0
   * pcts = [p5, p4, p3, p2, p1]
   */
  function negAdjustedMean(pcts) {
    const W = [1.0, 1.0, 1.0, 1.5, 2.0];
    const S = [5, 4, 3, 2, 1];
    let ws = 0, wt = 0;
    for (let i = 0; i < 5; i++) {
      const w = pcts[i] * W[i];
      ws += S[i] * w;
      wt += w;
    }
    return wt === 0 ? null : ws / wt;
  }

  /** Satisfaction rate: (4★ + 5★) / total */
  function satisfactionRate(pcts) {
    const total = pcts.reduce((a, b) => a + b, 0);
    return total === 0 ? 0 : (pcts[0] + pcts[1]) / total;
  }

  /** Wilson Score lower bound (95% CI) */
  function wilsonLower(p, n) {
    if (n === 0) return 0;
    const z2 = Z_95 * Z_95;
    const num = p + z2 / (2 * n) - Z_95 * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
    return Math.max(0, num / (1 + z2 / n));
  }

  // ─── Widget ───────────────────────────────────────────────────────────────────

  function renderStars(r) {
    return [1, 2, 3, 4, 5].map(i => {
      const cls = r >= i - 0.25 ? 'full' : r >= i - 0.75 ? 'half' : 'empty';
      return `<span class="tr-star tr-star--${cls}">&#9733;</span>`;
    }).join('');
  }

  function buildWidget(platform, amazonRating, trueRating, satRate, floor, n) {
    const diff      = trueRating - amazonRating;
    const diffStr   = (diff >= 0 ? '+' : '') + fmt(diff);
    const diffColor = diff < -0.1 ? '#B12704' : diff > 0.1 ? '#067D62' : '#666';
    const satPct    = Math.round(satRate * 100);
    const floorPct  = Math.round(floor * 100);
    const gapPct    = satPct - floorPct;
    const barColor  = satPct >= 80 ? '#067D62' : satPct >= 65 ? '#C79000' : '#B12704';
    const platLabel = platform.charAt(0).toUpperCase() + platform.slice(1);

    const w = document.createElement('div');
    w.id = WIDGET_ID;
    w.innerHTML = `
      <div class="tr-inner">
        <div class="tr-header-row">
          <span class="tr-label">TRUE RATING</span>
          <span class="tr-platform">${platLabel}</span>
          <button class="tr-help" type="button" aria-expanded="false">?</button>
        </div>

        <div class="tr-score-row">
          <div class="tr-stars">${renderStars(trueRating)}</div>
          <span class="tr-value">${fmt(trueRating)}</span>
          <span class="tr-diff" style="color:${diffColor}">${diffStr} vs displayed</span>
        </div>

        <div class="tr-bar-row">
          <div class="tr-track">
            <div class="tr-solid" style="width:${floorPct}%;background:${barColor}"></div>
            <div class="tr-fade"  style="width:${gapPct}%;background:${barColor}"></div>
          </div>
          <span class="tr-bar-label">
            <strong style="color:${barColor}">${satPct}%</strong> satisfied
            &middot; floor <strong>${floorPct}%</strong>
            <span class="tr-muted">(95% sure)</span>
          </span>
        </div>

        <div class="tr-sub">${n.toLocaleString()} reviews &middot; negativity-adjusted</div>

        <div class="tr-tooltip">
          <strong>How True Rating works</strong>
          <p><span class="tr-tag">Fake review correction</span>
          1★ reviews get 2× weight, 2★ get 1.5× — they're hardest to fake
          and most diagnostic of real quality issues.</p>
          <p><span class="tr-tag">Satisfaction rate</span>
          Your brain naturally splits reviews into satisfied (4★+5★) vs not.
          We show that % directly.</p>
          <p><span class="tr-tag">Wilson Score floor</span>
          Solid bar = 95% guaranteed. Faded = observed but uncertain.
          More reviews → smaller gap.</p>
          <code>(p̂ + z²/2n − z√(p̂(1−p̂)/n + z²/4n²)) / (1 + z²/n)</code>
        </div>
      </div>
    `;

    const btn = w.querySelector('.tr-help');
    const tip = w.querySelector('.tr-tooltip');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = tip.classList.toggle('tr-tooltip--open');
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', () => {
      tip.classList.remove('tr-tooltip--open');
      btn.setAttribute('aria-expanded', 'false');
    });

    return w;
  }

  // ─── Inject ───────────────────────────────────────────────────────────────────

  function inject(platform, widget) {
    const target = platform.target ? platform.target() : null;
    if (target) {
      target.parentNode.insertBefore(widget, target.nextSibling);
      return true;
    }
    // Universal fallback: insert after first star rating visible on page
    const fallback = document.querySelector('[class*="rating"], [class*="Rating"]');
    if (fallback) {
      fallback.parentNode.insertBefore(widget, fallback.nextSibling);
      return true;
    }
    return false;
  }

  // ─── Main ─────────────────────────────────────────────────────────────────────

  function run() {
    if (document.getElementById(WIDGET_ID)) return;

    const platform = detectPlatform();
    if (!platform) return;
    if (!platform.isProductPage()) return;

    const { rating, count, dist } = platform.extract();
    if (rating === null || count === 0 || !dist) return;

    const pcts = normaliseDist(dist);
    if (!pcts) return;

    const trueRating = negAdjustedMean(pcts);
    if (trueRating === null) return;

    const satRate = satisfactionRate(pcts);
    const floor   = wilsonLower(satRate, count);

    const widget = buildWidget(platform.name, rating, trueRating, satRate, floor, count);
    inject(platform, widget);
  }

  run();

  let attempts = 0;
  const timer = setInterval(() => {
    run();
    if (++attempts >= 20 || document.getElementById(WIDGET_ID)) clearInterval(timer);
  }, 800);

  new MutationObserver(() => {
    if (!document.getElementById(WIDGET_ID)) run();
  }).observe(document.body, { childList: true, subtree: true });

})();
