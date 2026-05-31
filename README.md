# True Rating 🔍

> The honest rating Amazon doesn't show you — statistically corrected, fake-review resistant, across 7 Indian and global platforms.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-brightgreen)
![Platforms](https://img.shields.io/badge/Platforms-7-blue)
![No API Keys](https://img.shields.io/badge/No%20API%20Keys-Required-orange)

---

## The Problem

Amazon's displayed rating is not a simple average. It's a machine-weighted score that boosts recent reviews, verified purchases, and "helpful" votes — and it completely ignores that up to **42% of reviews may be fake**. When you see 4.1★ on a product, you have no idea how much of that is real signal.

## What True Rating Does

True Rating reads the raw star histogram from any product page and computes a statistically honest score using two techniques:

- **1★ upweighting (2×)** — 1-star reviews are the hardest to fake and the most diagnostic signal of genuine problems. True Rating doubles their weight.
- **Wilson Score confidence interval** — the same statistical method used by Reddit, Yelp, and IMDb. It asks: *given this many reviews, what's the lower bound of buyer satisfaction we can be 95% confident about?*

The result: a corrected score that's harder to game, and a satisfaction percentage that tells you what fraction of real buyers are likely happy.

---

## Supported Platforms

| Platform | Region |
|---|---|
| Amazon | .in · .com · .co.uk · .ca · .de · .fr · .it · .es · .co.jp · .com.au |
| Flipkart | India |
| Myntra | India |
| Nykaa | India |
| Meesho | India |
| Snapdeal | India |
| AJIO | India |

---

## How It Works

```
Visit any product page
       ↓
Content script reads the star histogram from the DOM
       ↓
1★ reviews upweighted 2× to penalize fake review patterns
       ↓
Wilson Score lower bound computed at 95% confidence
       ↓
Corrected score + buyer satisfaction % shown in floating panel
       ↓
Badge flags if rating is significantly inflated (>0.3 delta)
```

---

## Installation (Developer Mode)

1. Clone or download this repo
2. Open Chrome → `chrome://extensions/`
3. Enable **Developer mode** (top right toggle)
4. Click **Load unpacked**
5. Select this folder
6. Visit any product on Amazon, Flipkart, Myntra, or any supported platform — the True Rating panel appears automatically

---

## File Structure

```
amazon-true-rating/
├── manifest.json   # Extension config (Manifest V3)
├── content.js      # Core logic — DOM scraping, Wilson Score, UI injection
├── content.css     # Styles for the injected rating panel
└── popup.html      # Extension popup (summary + platform list)
```

---

## Tech Stack

- **Chrome Extensions API** (Manifest V3)
- **Wilson Score** — statistically honest lower-bound confidence interval
- **1★ upweighting** — fake-review-resistant signal amplification
- Vanilla JavaScript — zero dependencies, fully offline
- Works on **10 Amazon domains + 6 Indian platforms**

---

## The Math

**Wilson Score Lower Bound:**
```
(p̂ + z²/2n − z√(p̂(1−p̂)/n + z²/4n²)) / (1 + z²/n)
```
Where `p̂` = fraction of positive reviews, `z` = 1.96 (95% confidence), `n` = total review count.

This gives the lowest buyer satisfaction rate we can be 95% confident about — not the optimistic average.

---

## Roadmap

- [ ] Sentiment analysis on written reviews (beyond star counts)
- [ ] Verified purchase ratio as a quality signal
- [ ] Price-per-satisfaction scoring
- [ ] Historical rating trend tracking

---

Built by [Shivam Sharda](https://shivam-portfolio-mauve.vercel.app/) · Part of a portfolio of tools built to solve real problems.
