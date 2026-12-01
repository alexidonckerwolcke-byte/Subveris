# Subveris Subscription Insights Extension

A cross-browser extension that automatically discovers and tracks your subscriptions through multiple methods:

✅ **Website visit tracking** - Detects when you visit subscription services  
✅ **Gmail receipt scanning** - Finds subscription confirmations in your email  
✅ **CSV import detection** - Auto-detects subscription lists you download  
✅ **Auth cookie scanning** - Identifies active service sessions without treating login as proof of payment
✅ **Checkout overlap alerts** - Warns when a likely subscription checkout overlaps an active subscription category

**Now available on:** Chrome • Edge • Firefox

## Quick Installation

### 🌐 Chrome & Edge (Easiest)
1. Go to your Subveris dashboard: **Files → Download Extension**
2. Extract the ZIP file
3. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge)
4. Enable "Developer mode" (top right)
5. Click "Load unpacked" and select the extracted folder
✅ Done!

### 🦊 Firefox (1 minute)
1. Open Firefox
2. Go to: https://addons.mozilla.org/firefox/addon/subveris-tracker/
3. Click "Add to Firefox"
✅ Done!

### Safari
Safari support is coming soon. The extension is currently available for Chrome, Edge, and Firefox.

For detailed guides, see: [INSTALL_FIREFOX.md](INSTALL_FIREFOX.md) and [COOKIE_DISCLOSURE.md](COOKIE_DISCLOSURE.md)

## First Time Setup

After installation:

1. **Open the extension popup** by clicking the Subveris icon
2. **Log in** with your Subveris email and password; Google-only accounts must set a password in Subveris first
3. **Have an active Premium or Family plan**; free accounts cannot use extension tracking
4. **Connect Gmail** in the popup if you want optional receipt scanning
5. **Visit any subscription site** to test tracking; Subveris does not need to remain open

## How It Works

### 📧 Gmail Receipt Scanning
- Checks recent Gmail messages for likely subscription receipts and renewals
- Requires explicit OAuth authorization for the restricted read-only scope `https://www.googleapis.com/auth/gmail.readonly`
- Scans headers and decoded text message parts locally; email bodies and attachments are not synced to Subveris
- Known providers get friendly names; other providers are inferred from the sender when subscription or renewal language is present
- Presents likely matches as pending candidates for user review and approval
- Runs periodically, with at least one hour between automatic Gmail scans

### 🌐 Website Visit Tracking
- Detects when you visit Netflix, Spotify, Disney+, and 20+ other services
- Logs time spent and usage patterns
- Uses Page Visibility API for accurate measurements

### 🛒 Subscription Checkout Overlap Alerts
- Locally checks visible page text on likely subscription checkout pages, including supported generic payment-provider checkouts
- Uses known service mappings and local text clues to identify the merchant and category; uncertain categories are ignored
- Sends only the inferred merchant name, page domain, and category to Subveris—not page text, checkout URLs, form values, or payment details
- When an active subscription exists in the same category, shows an in-extension warning and emails the account address, at most once per merchant every 24 hours
- Respects the account's email notification preference; the checkout is never blocked or changed

### 📁 CSV Auto-Detection
- Automatically finds subscription CSV files in your Downloads folder
- Parses files with flexible column detection
- Supports: subscriptions, invoices, billing reports

### 🍪 Auth Cookie Scanning  
- Scans your browser cookies once at login
- Identifies subscriptions from authentication tokens
- One-time operation, runs automatically

## Architecture

- **Background Service Worker** (`background.js`): Orchestrates all detection methods, syncs to backend every 5 minutes
- **Content Script** (`content.js`): Injects on web pages, tracks visits and usage time
- **Checkout Detection** (`checkout-detection.js`): Locally classifies likely recurring checkout pages without transmitting their content
- **Extension Popup** (`popup.html`/`popup.js`): Shows connection status and provides Gmail authorization UI
- **Backend Sync** (`/api/extension/detected-subscriptions`): Sends detected subscriptions to Subveris backend

## Data Privacy

- ✅ All data encrypted in transit (HTTPS)
- ✅ Gmail access is OAuth read-only
- ✅ Cookies are inspected only for supported-service login signals and are not intentionally stored as a cookie jar
- ✅ Passwords are not stored; short-lived extension session tokens are stored locally for authenticated syncing
- ✅ No tracking of your browsing behavior outside subscriptions
- ✅ All data tied to your account, never shared

## File Structure

```
extension/
├── manifest.json              # Extension configuration (Manifest V3)
├── background.js              # Service worker (all detection logic)
├── content.js                 # Content script (website visit tracking)
├── popup.html & popup.js      # Popup UI
├── inject.js                  # Helper for parsing email content
└── price-discovery-utils.cjs  # Utility functions
```

## Browser Compatibility

| Feature | Chrome | Edge | Firefox |
|---------|--------|------|---------|
| Website tracking | ✅ | ✅ | ✅ |
| Gmail scanning | ✅ | ✅ | ✅ |
| CSV detection | ✅ | ✅ | ✅ |
| Cookie scanning | ✅ | ✅ | ✅ |

## Troubleshooting

**Extension not appearing in toolbar?**
- Go to your browser's extension settings
- Find "Subveris Subscription Insights" and enable it
- Restart the browser

**Gmail connection failing?**
- Make sure you're logged into Google
- Check that your browser allows pop-ups
- Try clearing cookies and reconnecting

**Subscriptions not detected?**
- Verify the extension is enabled
- Visit the subscription site and reload
- Wait 5+ minutes for Gmail scan to complete

## Support

- 📖 Full docs: https://subveris.app/docs
- 💬 Contact: help@subveris.io
- 🐛 Report issues: https://github.com/subveris/extension/issues

## Next Steps

After installing:
1. 📊 Check your Dashboard to see detected subscriptions
2. 💰 Visit Insights for savings recommendations
3. ⚙️ Adjust settings in Connected Services

---

Made with ❤️ by Subveris  
Last updated: 2026