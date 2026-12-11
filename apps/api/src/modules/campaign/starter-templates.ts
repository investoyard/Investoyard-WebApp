/**
 * The starter template set for the IPO Campaign Module (2026-12-11), imported
 * as version 1 DRAFTS by "Import starter templates". Compliance approves each
 * one before it is used.
 *
 * GENERATED from the original template file (12 post types) plus the drafts
 * made on 2026-12-11:
 *   - the risk line on every text and the distributor disclaimer on every
 *     Brand text, where the original lacked them;
 *   - SME fixes: {min_bid} (an SME minimum bid is 2 lots) and
 *     {source_exchange} / {listing_exchange} in place of a fixed "NSE/BSE";
 *   - an X version (x_en, 280 characters with a link counted as 23) of every
 *     template, carrying the short risk line {risk_x};
 *   - seven new templates (DRHP / SEBI nod, price band, countdown, snapshot,
 *     last 90 minutes, two milestones), Gujarati marked for a native check.
 * Edit templates in the admin screen afterwards; this file only seeds an
 * empty table.
 */
export interface StarterTemplate {
  stageKey: string;
  name: string;
  timing: Record<string, unknown> | null;
  content: Record<string, any>;
  needsNativeCheck: boolean;
  source: 'import' | 'drafted';
  notes: string | null;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    "stageKey": "opens_today",
    "name": "Issue opens today",
    "timing": {
      "when": "open",
      "time": "08:30",
      "live": false,
      "catchUp": true
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO is open for subscription today 📢\n\n▪️ Price band: ₹{price_band} per share\n▪️ Lot size: {lot_size} shares (₹{min_inv} at upper band)\n▪️ Issue closes: {close_date}\n▪️ Listing: {exchanges}\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO opens today*\nPrice band ₹{price_band} | Lot {lot_size} shares | Closes {close_date}\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO આજે ઓપન થયો છે*\nPrice band ₹{price_band} | Lot size {lot_size} શેર | {close_date} સુધી apply કરી શકાશે\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "{company} IPO Opens Today",
          "subline": "Price band ₹{price_band}",
          "points": [
            "Lot size: {lot_size} shares",
            "Min. ₹{min_inv}",
            "Closes {close_date}"
          ]
        },
        "x_en": "{company} IPO opens today 📢\nPrice band ₹{price_band} · lot {lot_size} shares · closes {close_date}.\nDetails: {brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "Bidding opens today for the {legal_name} ({company}) IPO.\n\n• Price band: ₹{price_band}\n• Minimum bid: {min_bid} shares\n• Bidding window: {open_date} – {close_date}\n• Proposed listing: {exchanges}\n\n{ghost_cta}\n\n{risk_en}",
        "en_short": "{company} IPO: bidding window {open_date} – {close_date}. Band ₹{price_band}, minimum {min_bid} shares.\n{ghost_cta}\n{risk_en}",
        "gu_short": "{company} IPO માટે bidding આજથી શરૂ.\nPrice band ₹{price_band}, minimum {min_bid} શેર, છેલ્લો દિવસ {close_date}.\n{ghost_cta_gu}\n{risk_gu}",
        "creative": {
          "headline": "IPO Watch: {company}",
          "subline": "Bidding {open_date} – {close_date}",
          "points": [
            "Band ₹{price_band}",
            "Min. bid {min_bid} shares",
            "Listing: {exchanges}"
          ]
        },
        "x_en": "Bidding opens today for the {company} IPO. Band ₹{price_band}, minimum {min_bid} shares, window {open_date} – {close_date}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "explainer",
    "name": "Company explainer (from RHP)",
    "timing": {
      "when": "open+1",
      "time": "10:00",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "Know the company: {company} ({legal_name})\n\n{about}\n\nKey facts from the RHP:\n{highlights}\n\nIssue closes {close_date}. {brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*Know {company} before you apply*\n{highlights}\nIssue closes {close_date}. {brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} વિશે જાણો*\n{highlights_gu}\nIssue {close_date} એ close થશે. {brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Know {company}",
          "subline": "Key facts from the RHP",
          "points": [
            "{h1}",
            "{h2}",
            "{h3}"
          ]
        },
        "x_en": "Know {company} before the issue closes on {close_date}:\n{highlights_short}\nDetails: {brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "{company} IPO explained in 60 seconds 🧵\n\n{about}\n\nWhat the RHP says:\n{highlights}\n\nSource: RHP dated {rhp_date}.\n{ghost_cta}\n\n{risk_en}",
        "en_short": "{company} IPO in brief:\n{highlights}\nSource: RHP. {risk_en}",
        "gu_short": "{company} IPO ટૂંકમાં:\n{highlights_gu}\nSource: RHP. {risk_gu}",
        "creative": {
          "headline": "{company} IPO in 60 Seconds",
          "subline": "What the RHP says",
          "points": [
            "{h1}",
            "{h2}",
            "{h3}"
          ]
        },
        "x_en": "{company} IPO in brief:\n{highlights_short}\nSource: RHP. {risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "sub_update",
    "name": "Subscription status (end of day)",
    "timing": {
      "when": "each_bid_day_except_close",
      "time": "18:30",
      "live": true,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO | Day {day_no} subscription status 📊\n(as of {asof})\n\nRetail: {retail_x}x\nNII: {nii_x}x\nQIB: {qib_x}x\nOverall: {total_x}x\n\nIssue closes {close_date}. {brand_cta}\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO Day {day_no}* (as of {asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x | Overall {total_x}x\nCloses {close_date}. {brand_cta}\n_Source: {source_exchange}. {risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO Day {day_no} subscription* ({asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x | Total {total_x}x\n{close_date} સુધી apply કરી શકાશે. {brand_cta_gu}\n_Source: {source_exchange}. {risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "{company} IPO: Day {day_no}",
          "subline": "Subscribed {total_x}x",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        },
        "x_en": "{company} IPO Day {day_no} ({asof}): {total_x}x overall.\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\nSource: {source_exchange}. {brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "{company} IPO subscription after Day {day_no}\n\nOverall: {total_x}x\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\n\nData: exchange websites, as of {asof}.\n{risk_en}",
        "en_short": "{company} IPO, Day {day_no}: {total_x}x overall (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: exchanges, {asof}.\n{risk_en}",
        "gu_short": "{company} IPO, Day {day_no}: કુલ {total_x}x subscribe (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: exchanges, {asof}.\n{risk_gu}",
        "creative": {
          "headline": "{company} IPO: Day {day_no} Data",
          "subline": "{total_x}x overall",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        },
        "x_en": "{company} IPO Day {day_no}: {total_x}x overall (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "how_to_apply",
    "name": "How to apply via UPI (education)",
    "timing": {
      "when": "first_weekend_day_in_window",
      "time": "11:00",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "How to apply for the {company} IPO in 4 steps:\n\n1️⃣ Choose the IPO and enter bid: {lot_size} shares or multiples\n2️⃣ Select price or tick 'Cut-off'\n3️⃣ Enter your UPI ID\n4️⃣ Approve the mandate in your UPI app before {upi_cutoff}\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*Apply for {company} IPO in 4 steps*\n1. Bid {lot_size} shares or multiples\n2. Choose price / cut-off\n3. Enter UPI ID\n4. Approve mandate before {upi_cutoff}\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO માં 4 steps માં apply કરો*\n1. {lot_size} શેર અથવા તેના multiple માં bid\n2. Price / cut-off select કરો\n3. UPI ID નાખો\n4. {upi_cutoff} પહેલાં UPI app માં mandate approve કરો\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Apply in 4 Steps",
          "subline": "{company} IPO via UPI",
          "points": [
            "Bid {lot_size} shares",
            "Cut-off price",
            "Approve UPI by {upi_cutoff}"
          ]
        },
        "x_en": "Apply for the {company} IPO via UPI: bid {min_bid} shares or more, choose price or cut-off, enter your UPI ID, approve the mandate by {upi_cutoff}.\n{brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "Applying for an IPO through UPI: a quick guide (example: {company} IPO)\n\n• Bid in lots ({lot_size} shares per lot)\n• Retail bidders can choose the cut-off price\n• A mandate request comes to your UPI app; funds are only blocked, not debited\n• Mandate must be approved by {upi_cutoff}\n• Not allotted? The block is released\n\n{risk_en}",
        "en_short": "IPO via UPI: bid in lots, approve the mandate in your UPI app, funds are blocked not debited. {company} IPO mandate deadline: {upi_cutoff}.\n{risk_en}",
        "gu_short": "UPI થી IPO: lot માં bid કરો, UPI app માં mandate approve કરો, પૈસા block થાય છે, debit નહીં. {company} IPO mandate deadline: {upi_cutoff}.\n{risk_gu}",
        "creative": {
          "headline": "IPO via UPI, Explained",
          "subline": "Blocked, not debited",
          "points": [
            "Bid in lots",
            "Approve mandate",
            "Deadline {upi_cutoff}"
          ]
        },
        "x_en": "IPO via UPI: bid in lots, approve the mandate in your UPI app; funds are blocked, not debited. {company} IPO mandate deadline: {upi_cutoff}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "weekend_reminder",
    "name": "Closes next working day",
    "timing": {
      "when": "day_before_close_if_holiday",
      "time": "18:00",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "Reminder: {company} IPO closes tomorrow, {close_date} ⏰\n\nUPI mandate must be approved by {upi_cutoff}.\nPrice band ₹{price_band} | Lot {lot_size} shares\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*Reminder: {company} IPO closes tomorrow ({close_date})*\nApprove UPI mandate by {upi_cutoff}.\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*યાદ રાખો: {company} IPO કાલે ({close_date}) close થશે*\nUPI mandate {upi_cutoff} સુધીમાં approve કરવું.\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Closes Tomorrow",
          "subline": "{company} IPO, {close_date}",
          "points": [
            "UPI by {upi_cutoff}",
            "Band ₹{price_band}",
            "Lot {lot_size} shares"
          ]
        },
        "x_en": "Reminder: {company} IPO closes tomorrow, {close_date}. Approve your UPI mandate by {upi_cutoff}.\n{brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "Heads-up for the week: the {company} IPO bidding window ends tomorrow, {close_date}. UPI mandates must be approved by {upi_cutoff}.\n\n{risk_en}",
        "en_short": "{company} IPO bidding ends tomorrow ({close_date}), UPI mandate by {upi_cutoff}.\n{risk_en}",
        "gu_short": "{company} IPO નું bidding કાલે ({close_date}) પૂરું થશે, UPI mandate {upi_cutoff} સુધી.\n{risk_gu}",
        "creative": {
          "headline": "Window Closes Tomorrow",
          "subline": "{company} IPO",
          "points": [
            "{close_date}",
            "UPI by {upi_cutoff}",
            "Min. {min_bid} shares"
          ]
        },
        "x_en": "{company} IPO bidding ends tomorrow ({close_date}); UPI mandates by {upi_cutoff}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "last_day",
    "name": "Last day to apply",
    "timing": {
      "when": "close",
      "time": "08:30",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "Last day to apply: {company} IPO closes today ⏳\n\n▪️ Price band: ₹{price_band}\n▪️ Lot size: {lot_size} shares\n▪️ Approve UPI mandate by {upi_cutoff}\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*Last day: {company} IPO closes today*\nApprove UPI mandate by {upi_cutoff}.\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*છેલ્લો દિવસ: {company} IPO આજે close થશે*\nUPI mandate {upi_cutoff} સુધીમાં approve કરો.\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Last Day Today",
          "subline": "{company} IPO",
          "points": [
            "Band ₹{price_band}",
            "Lot {lot_size} shares",
            "UPI by {upi_cutoff}"
          ]
        },
        "x_en": "Last day: {company} IPO closes today ⏳\nBand ₹{price_band} · lot {lot_size} shares · approve UPI by {upi_cutoff}.\n{brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_long": "Final day of bidding for the {company} IPO.\n\nBand ₹{price_band} · Lot {lot_size} shares · UPI mandate deadline {upi_cutoff}.\n\n{ghost_cta}\n\n{risk_en}",
        "en_short": "Today is the final bidding day for the {company} IPO. UPI mandate deadline: {upi_cutoff}.\n{risk_en}",
        "gu_short": "આજે {company} IPO નો છેલ્લો bidding day છે. UPI mandate deadline: {upi_cutoff}.\n{risk_gu}",
        "creative": {
          "headline": "Final Bidding Day",
          "subline": "{company} IPO",
          "points": [
            "Band ₹{price_band}",
            "Lot {lot_size}",
            "UPI by {upi_cutoff}"
          ]
        },
        "x_en": "Final bidding day for the {company} IPO. Band ₹{price_band}, UPI mandate deadline {upi_cutoff}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "upi_cutoff",
    "name": "UPI cut-off reminder",
    "timing": {
      "when": "close",
      "time": "14:00",
      "live": false,
      "catchUp": false,
      "platforms": [
        "whatsapp"
      ]
    },
    "content": {
      "brand": {
        "en_short": "*Only a few hours left:* {company} IPO UPI mandate must be approved by {upi_cutoff} today. Check your UPI app now.\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*થોડા કલાક બાકી:* {company} IPO નું UPI mandate આજે {upi_cutoff} સુધીમાં approve કરો. તમારી UPI app check કરો.\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "A few hours left: approve your {company} IPO UPI mandate by {upi_cutoff} today.\n{brand_link}\n{risk_x}"
      },
      "ghost": {
        "en_short": "{company} IPO: UPI mandate window closes at {upi_cutoff} today. Pending mandates lapse after that.\n{risk_en}",
        "gu_short": "{company} IPO: UPI mandate window આજે {upi_cutoff} એ બંધ થશે. પછી pending mandate lapse થઈ જશે.\n{risk_gu}",
        "x_en": "{company} IPO: the UPI mandate window closes at {upi_cutoff} today; pending mandates lapse after that.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "final_sub",
    "name": "Final subscription",
    "timing": {
      "when": "close",
      "time": "19:30",
      "live": true,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO closes, subscribed {total_x}x overall ✅\n\nRetail: {retail_x}x\nNII: {nii_x}x\nQIB: {qib_x}x\n\nAllotment expected on {allot_date}. Thank you to everyone who applied through InvestoYard.\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO final subscription: {total_x}x*\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\nAllotment expected {allot_date}.\n_Source: {source_exchange}._\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO final subscription: {total_x}x*\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\nAllotment {allot_date} એ અપેક્ષિત.\n_Source: {source_exchange}._\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Subscribed {total_x}x",
          "subline": "{company} IPO closes",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        },
        "x_en": "{company} IPO closed at {total_x}x overall.\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\nAllotment expected {allot_date}. Source: {source_exchange}.\n{risk_x}"
      },
      "ghost": {
        "en_long": "{company} IPO bidding has closed.\n\nFinal subscription: {total_x}x\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\n\nBasis of allotment expected on {allot_date}.\nData: exchange websites.\n{risk_en}",
        "en_short": "{company} IPO closed at {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Allotment expected {allot_date}.\n{risk_en}",
        "gu_short": "{company} IPO {total_x}x subscribe થઈને close થયો (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Allotment {allot_date} એ અપેક્ષિત.\n{risk_gu}",
        "creative": {
          "headline": "{company} IPO: {total_x}x",
          "subline": "Bidding closed",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        },
        "x_en": "{company} IPO closed at {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Allotment expected {allot_date}. Data: {source_exchange}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": "Compliance: \"Thank you to everyone who applied through InvestoYard\" — confirm the wording."
  },
  {
    "stageKey": "allotment",
    "name": "Check allotment status",
    "timing": {
      "when": "allotment",
      "time": "19:00",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO allotment status 🔎\n\nCheck on:\n▪️ Registrar ({registrar}): {registrar_link}\n▪️ {source_exchange} IPO allotment page\n\nKeep your PAN or application number ready. Unblocking of funds and demat credit are expected on {credit_date}.\n\n{brand_cta}\n{brand_disclaimer}\n{risk_en}",
        "en_short": "*{company} IPO allotment status*\nCheck: {registrar_link} (or {source_exchange})\nPAN / application no. needed. Demat credit expected {credit_date}.\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO allotment status*\nઅહીં check કરો: {registrar_link} (અથવા {source_exchange})\nPAN / application number જોઈશે. Demat credit {credit_date} એ અપેક્ષિત.\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Allotment Status",
          "subline": "{company} IPO",
          "points": [
            "Registrar: {registrar}",
            "Use PAN / App no.",
            "Credit {credit_date}"
          ]
        },
        "x_en": "{company} IPO allotment status: check at {registrar_link} with your PAN. Demat credit expected {credit_date}.\n{risk_x}"
      },
      "ghost": {
        "en_long": "How to check your {company} IPO allotment:\n\n1. Visit the registrar site ({registrar}): {registrar_link}\n2. Select the company\n3. Enter PAN / application no. / DP ID\n\nRefunds/unblocking and demat credit are expected on {credit_date}; listing on {listing_date}.\n{risk_en}",
        "en_short": "{company} IPO allotment: check at {registrar_link} or {source_exchange} with PAN. Credit expected {credit_date}.\n{risk_en}",
        "gu_short": "{company} IPO allotment: {registrar_link} અથવા {source_exchange} પર PAN થી check કરો. Credit {credit_date} એ અપેક્ષિત.\n{risk_gu}",
        "creative": {
          "headline": "Got the Allotment?",
          "subline": "{company} IPO",
          "points": [
            "Registrar site",
            "Enter PAN",
            "Listing {listing_date}"
          ]
        },
        "x_en": "{company} IPO allotment: check on the registrar site ({registrar}) with your PAN. Credit expected {credit_date}, listing {listing_date}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "listing_preopen",
    "name": "Listing day (before open)",
    "timing": {
      "when": "listing",
      "time": "08:30",
      "live": false,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "{company} lists on {exchanges} today 🔔\n\nIssue price: ₹{issue_price}\nTrading in the stock is expected to begin after the special pre-open session.\n\nThank you to all our investors.\n{brand_disclaimer}\n{risk_en}",
        "en_short": "*{company} lists today on {exchanges}*\nIssue price ₹{issue_price}. Trading starts after the special pre-open session.\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} આજે {exchanges} પર list થશે*\nIssue price ₹{issue_price}. Special pre-open session પછી trading શરૂ થશે.\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Listing Today",
          "subline": "{company} on {exchanges}",
          "points": [
            "Issue price ₹{issue_price}",
            "Pre-open session first",
            "Trading after pre-open"
          ]
        },
        "x_en": "{company} lists on {exchanges} today 🔔 Issue price ₹{issue_price}. Trading starts after the special pre-open session.\n{risk_x}"
      },
      "ghost": {
        "en_long": "Listing day: {company} shares debut on {exchanges} today.\n\nIssue price: ₹{issue_price}. Price discovery happens in the special pre-open session before regular trading.\n{risk_en}",
        "en_short": "{company} lists today on {exchanges}. Issue price ₹{issue_price}.\n{risk_en}",
        "gu_short": "{company} આજે {exchanges} પર list થાય છે. Issue price ₹{issue_price}.\n{risk_gu}",
        "creative": {
          "headline": "Debut Day: {company}",
          "subline": "Listing on {exchanges}",
          "points": [
            "Issue price ₹{issue_price}",
            "Pre-open price discovery",
            "Then regular trading"
          ]
        },
        "x_en": "Listing day: {company} debuts on {exchanges} today. Issue price ₹{issue_price}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "listing_live",
    "name": "Listing price",
    "timing": {
      "when": "listing",
      "time": "10:15",
      "live": true,
      "catchUp": false
    },
    "content": {
      "brand": {
        "en_long": "{company} has listed on {exchanges}\n\nIssue price: ₹{issue_price}\nListing price ({listing_exchange}): ₹{listing_price}\n\nThank you for applying through InvestoYard.\nSource: {listing_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} listed* | Issue ₹{issue_price} | Listing ({listing_exchange}) ₹{listing_price}\n_Source: {listing_exchange}._\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} list થયો* | Issue ₹{issue_price} | Listing ({listing_exchange}) ₹{listing_price}\n_Source: {listing_exchange}._\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "{company} Has Listed",
          "subline": "Listing price ₹{listing_price}",
          "points": [
            "Issue ₹{issue_price}",
            "{exchanges}",
            "Source: {listing_exchange}"
          ]
        },
        "x_en": "{company} has listed on {exchanges}.\nIssue price ₹{issue_price} · listing price ({listing_exchange}) ₹{listing_price}.\nSource: {listing_exchange}.\n{risk_x}"
      },
      "ghost": {
        "en_long": "{company} listing update\n\nIssue price: ₹{issue_price}\nListing price on {listing_exchange}: ₹{listing_price}\n\nData: {listing_exchange}. {risk_en}",
        "en_short": "{company} listed at ₹{listing_price} on {listing_exchange} vs issue price ₹{issue_price}. Data: {listing_exchange}.\n{risk_en}",
        "gu_short": "{company} {listing_exchange} પર ₹{listing_price} એ list થયો (issue price ₹{issue_price}). Data: {listing_exchange}.\n{risk_gu}",
        "creative": {
          "headline": "{company} Listing Update",
          "subline": "₹{listing_price} on NSE",
          "points": [
            "Issue ₹{issue_price}",
            "Data: {listing_exchange}",
            ""
          ]
        },
        "x_en": "{company} listed at ₹{listing_price} on {listing_exchange} against an issue price of ₹{issue_price}. Data: {listing_exchange}.\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": "The Brand text was made neutral (no celebration emoji) because a listing can be below the issue price."
  },
  {
    "stageKey": "thank_you",
    "name": "Thank you / next IPO",
    "timing": {
      "when": "listing+1",
      "time": "11:00",
      "live": false,
      "catchUp": false,
      "modes": [
        "brand"
      ]
    },
    "content": {
      "brand": {
        "en_long": "Thank you for being part of the {company} IPO journey with InvestoYard 🙏\n\nStay tuned for upcoming IPOs. Follow us for timely updates.\n\n{brand_cta}\n{brand_disclaimer}\n{risk_en}",
        "en_short": "Thank you for applying to the {company} IPO with InvestoYard. More IPO updates coming soon.\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "{company} IPO માં InvestoYard સાથે જોડાવા બદલ આભાર. આવનારા IPO ના updates માટે જોડાયેલા રહો.\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "creative": {
          "headline": "Thank You",
          "subline": "{company} IPO with InvestoYard",
          "points": [
            "Upcoming IPOs",
            "Timely updates",
            "Follow us"
          ]
        },
        "x_en": "Thank you for being part of the {company} IPO with InvestoYard. More IPO updates coming soon.\n{brand_link}\n{risk_x}"
      }
    },
    "needsNativeCheck": false,
    "source": "import",
    "notes": null
  },
  {
    "stageKey": "drhp_nod",
    "name": "DRHP filed / SEBI nod",
    "timing": {
      "when": "drhp_event",
      "time": "18:00",
      "live": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO update 📄\n\n{legal_name} {filing_text} on {filing_date}.\n\nThe price band, dates and lot size will be announced in the RHP. We will share them here as soon as they are out.\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO update*\n{legal_name} {filing_text} on {filing_date}. Price band and dates will follow in the RHP.\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO update*\n{legal_name} {filing_text_gu} ({filing_date}).\nPrice band અને તારીખો RHP માં જાહેર થશે.\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO update: {legal_name} {filing_text} on {filing_date}. Price band and dates will follow in the RHP.\n{risk_x}",
        "creative": {
          "headline": "{company} IPO Update",
          "subline": "{filing_short}",
          "points": [
            "{filing_date}",
            "Price band in the RHP",
            "Dates to follow"
          ]
        }
      },
      "ghost": {
        "en_long": "{legal_name} ({company}) {filing_text} on {filing_date}.\n\nThe issue size, price band and dates will be set out in the red herring prospectus.\n\n{ghost_cta}\n\n{risk_en}",
        "en_short": "{legal_name} {filing_text} on {filing_date}. Price band and dates will be in the RHP.\n{risk_en}",
        "gu_short": "{legal_name} {filing_text_gu} ({filing_date}). Price band અને તારીખો RHP માં આવશે.\n{risk_gu}",
        "x_en": "{legal_name} ({company}) {filing_text} on {filing_date}. Price band and dates will be in the RHP.\n{risk_x}",
        "creative": {
          "headline": "IPO Pipeline: {company}",
          "subline": "{filing_short}",
          "points": [
            "{filing_date}",
            "RHP to follow",
            "Watch this space"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "price_band",
    "name": "Price band announced",
    "timing": {
      "when": "price_band_announced",
      "time": "18:00",
      "live": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO: price band ₹{price_band} 📢\n\n▪️ Bidding: {open_date} – {close_date}\n▪️ Lot size: {lot_size} shares (minimum ₹{min_inv} at upper band)\n▪️ Issue size: {issue_size}\n▪️ Listing: {exchanges}\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO price band ₹{price_band}*\nBidding {open_date} – {close_date} | Lot {lot_size} shares | Min. ₹{min_inv}\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO નો price band ₹{price_band}*\nBidding {open_date} – {close_date} | Lot size {lot_size} શેર | ઓછામાં ઓછું ₹{min_inv}\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO price band: ₹{price_band}. Bidding {open_date} – {close_date}, lot {lot_size} shares, minimum ₹{min_inv}.\n{brand_link}\n{risk_x}",
        "creative": {
          "headline": "{company} IPO",
          "subline": "Price band ₹{price_band}",
          "points": [
            "Opens {open_date}",
            "Lot {lot_size} shares",
            "Min. ₹{min_inv}"
          ]
        }
      },
      "ghost": {
        "en_long": "Price band set for the {legal_name} ({company}) IPO.\n\n• Price band: ₹{price_band}\n• Minimum bid: {min_bid} shares\n• Bidding window: {open_date} – {close_date}\n• Issue size: {issue_size}\n• Proposed listing: {exchanges}\n\n{ghost_cta}\n\n{risk_en}",
        "en_short": "{company} IPO: price band ₹{price_band}, minimum {min_bid} shares, bidding {open_date} – {close_date}.\n{ghost_cta}\n{risk_en}",
        "gu_short": "{company} IPO: price band ₹{price_band}, ઓછામાં ઓછા {min_bid} શેર, bidding {open_date} – {close_date}.\n{ghost_cta_gu}\n{risk_gu}",
        "x_en": "{company} IPO: price band ₹{price_band}, minimum bid {min_bid} shares, bidding {open_date} – {close_date}, listing on {exchanges}.\n{risk_x}",
        "creative": {
          "headline": "IPO Watch: {company}",
          "subline": "Band ₹{price_band}",
          "points": [
            "{open_date} – {close_date}",
            "Min. bid {min_bid} shares",
            "Listing: {exchanges}"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "countdown",
    "name": "Countdown (T-3, T-2, T-1)",
    "timing": {
      "when": "open-3|open-2|open-1",
      "time": "10:00",
      "live": false
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO {days_text} ⏳ ({open_date})\n\n▪️ Price band: ₹{price_band}\n▪️ Lot size: {lot_size} shares (₹{min_inv} at upper band)\n▪️ Closes: {close_date}\n▪️ Listing: {exchanges}\n\n{brand_cta}\n\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO {days_text}* ({open_date})\nPrice band ₹{price_band} | Lot {lot_size} shares | Closes {close_date}\n{brand_cta}\n_{risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO {days_text_gu}* ({open_date})\nPrice band ₹{price_band} | Lot size {lot_size} શેર | {close_date} એ close થશે\n{brand_cta_gu}\n_{risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO {days_text} ({open_date}). Price band ₹{price_band}, lot {lot_size} shares, closes {close_date}.\n{brand_link}\n{risk_x}",
        "creative": {
          "headline": "{company} IPO",
          "subline": "{days_text_title}",
          "points": [
            "Opens {open_date}",
            "Band ₹{price_band}",
            "Lot {lot_size} shares"
          ]
        }
      },
      "ghost": {
        "en_long": "The {legal_name} ({company}) IPO {days_text}, on {open_date}.\n\n• Price band: ₹{price_band}\n• Minimum bid: {min_bid} shares\n• Bidding window: {open_date} – {close_date}\n\n{ghost_cta}\n\n{risk_en}",
        "en_short": "{company} IPO {days_text} ({open_date}). Band ₹{price_band}, minimum {min_bid} shares.\n{risk_en}",
        "gu_short": "{company} IPO {days_text_gu} ({open_date}). Price band ₹{price_band}, ઓછામાં ઓછા {min_bid} શેર.\n{risk_gu}",
        "x_en": "The {company} IPO {days_text} ({open_date}). Band ₹{price_band}, minimum bid {min_bid} shares, closes {close_date}.\n{risk_x}",
        "creative": {
          "headline": "IPO Watch: {company}",
          "subline": "{days_text_title}",
          "points": [
            "{open_date} – {close_date}",
            "Band ₹{price_band}",
            "Min. bid {min_bid} shares"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "snapshot",
    "name": "Subscription snapshot (during the day)",
    "timing": {
      "when": "snapshot",
      "time": "13:00",
      "live": true
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO | Day {day_no} subscription so far 📊\n(as of {asof})\n\nRetail: {retail_x}x\nNII: {nii_x}x\nQIB: {qib_x}x\nOverall: {total_x}x\n\nIssue closes {close_date}. {brand_cta}\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO Day {day_no}, so far* ({asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x | Overall {total_x}x\nCloses {close_date}. {brand_cta}\n_Source: {source_exchange}. {risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO Day {day_no} subscription અત્યાર સુધી* ({asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x | Total {total_x}x\n{close_date} સુધી apply કરી શકાશે. {brand_cta_gu}\n_Source: {source_exchange}. {risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO Day {day_no} so far ({asof}): {total_x}x overall.\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\nSource: {source_exchange}. {brand_link}\n{risk_x}",
        "creative": {
          "headline": "{company} IPO: Day {day_no}",
          "subline": "{total_x}x so far",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        }
      },
      "ghost": {
        "en_long": "{company} IPO subscription so far, Day {day_no}\n\nOverall: {total_x}x\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\n\nData: {source_exchange}, as of {asof}.\n{risk_en}",
        "en_short": "{company} IPO, Day {day_no} so far: {total_x}x overall (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_en}",
        "gu_short": "{company} IPO, Day {day_no} અત્યાર સુધી: કુલ {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_gu}",
        "x_en": "{company} IPO, Day {day_no} so far: {total_x}x overall (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_x}",
        "creative": {
          "headline": "{company} IPO: Day {day_no}",
          "subline": "{total_x}x so far",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "snapshot_last",
    "name": "Last 90 minutes (close day)",
    "timing": {
      "when": "close",
      "time": "15:30",
      "live": true
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO closes today at {close_time} ⏳\n\nSubscription so far (as of {asof}):\nRetail: {retail_x}x\nNII: {nii_x}x\nQIB: {qib_x}x\nOverall: {total_x}x\n\nApprove your UPI mandate by {upi_cutoff}. {brand_cta}\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO closes today at {close_time}*\nSo far ({asof}): Overall {total_x}x | Retail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\nApprove UPI by {upi_cutoff}. {brand_cta}\n_Source: {source_exchange}. {risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO આજે {close_time} એ close થશે*\nઅત્યાર સુધી ({asof}): Total {total_x}x | Retail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\nUPI mandate {upi_cutoff} સુધીમાં approve કરો. {brand_cta_gu}\n_Source: {source_exchange}. {risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO closes today at {close_time}. So far ({asof}): {total_x}x overall, Retail {retail_x}x · NII {nii_x}x · QIB {qib_x}x. Approve UPI by {upi_cutoff}.\n{brand_link}\n{risk_x}",
        "creative": {
          "headline": "Closes Today, {close_time}",
          "subline": "{company}: {total_x}x so far",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "UPI by {upi_cutoff}"
          ]
        }
      },
      "ghost": {
        "en_long": "The {company} IPO closes today at {close_time}.\n\nSubscription so far: {total_x}x overall\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\n\nUPI mandate deadline: {upi_cutoff}. Data: {source_exchange}, as of {asof}.\n{risk_en}",
        "en_short": "{company} IPO closes today at {close_time}. So far {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). UPI deadline {upi_cutoff}. Data: {source_exchange}, {asof}.\n{risk_en}",
        "gu_short": "{company} IPO આજે {close_time} એ close થશે. અત્યાર સુધી {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). UPI deadline {upi_cutoff}. Data: {source_exchange}, {asof}.\n{risk_gu}",
        "x_en": "The {company} IPO closes today at {close_time}. So far {total_x}x (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). UPI deadline {upi_cutoff}. Data: {source_exchange}, {asof}.\n{risk_x}",
        "creative": {
          "headline": "Closing Today: {company}",
          "subline": "{total_x}x so far",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "UPI by {upi_cutoff}"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "milestone_overall",
    "name": "Milestone: overall subscription",
    "timing": {
      "when": "milestone",
      "time": "live",
      "live": true
    },
    "content": {
      "brand": {
        "en_long": "{company} IPO is now {milestone_text} 📈\n(as of {asof})\n\nRetail: {retail_x}x\nNII: {nii_x}x\nQIB: {qib_x}x\n\nIssue closes {close_date}. {brand_cta}\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO is now {milestone_text}* ({asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\nCloses {close_date}. {brand_cta}\n_Source: {source_exchange}. {risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO {milestone_text_gu}* ({asof})\nRetail {retail_x}x | NII {nii_x}x | QIB {qib_x}x\n{close_date} સુધી apply કરી શકાશે. {brand_cta_gu}\n_Source: {source_exchange}. {risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "{company} IPO is now {milestone_text} ({asof}).\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\nSource: {source_exchange}. {brand_link}\n{risk_x}",
        "creative": {
          "headline": "{milestone_title}",
          "subline": "{company} IPO",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        }
      },
      "ghost": {
        "en_long": "The {company} IPO is now {milestone_text}.\n\nRetail {retail_x}x · NII {nii_x}x · QIB {qib_x}x\n\nData: {source_exchange}, as of {asof}.\n{risk_en}",
        "en_short": "The {company} IPO is now {milestone_text} (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_en}",
        "gu_short": "{company} IPO {milestone_text_gu} (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_gu}",
        "x_en": "The {company} IPO is now {milestone_text} (Retail {retail_x}x, NII {nii_x}x, QIB {qib_x}x). Data: {source_exchange}, {asof}.\n{risk_x}",
        "creative": {
          "headline": "{milestone_title}",
          "subline": "{company} IPO",
          "points": [
            "Retail {retail_x}x",
            "NII {nii_x}x",
            "QIB {qib_x}x"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "milestone_category",
    "name": "Milestone: a category fully subscribed",
    "timing": {
      "when": "milestone",
      "time": "live",
      "live": true
    },
    "content": {
      "brand": {
        "en_long": "The {category} portion of the {company} IPO is fully subscribed ✅\n(as of {asof})\n\n{category}: {category_x}x\nOverall: {total_x}x\n\nIssue closes {close_date}. {brand_cta}\n\nSource: {source_exchange}.\n{risk_en}\n{brand_disclaimer}",
        "en_short": "*{company} IPO: {category} portion fully subscribed* ({asof})\n{category} {category_x}x | Overall {total_x}x\nCloses {close_date}. {brand_cta}\n_Source: {source_exchange}. {risk_en}_\n{brand_disclaimer}",
        "gu_short": "*{company} IPO નો {category} portion પૂરેપૂરો subscribe થયો* ({asof})\n{category} {category_x}x | Total {total_x}x\n{close_date} સુધી apply કરી શકાશે. {brand_cta_gu}\n_Source: {source_exchange}. {risk_gu}_\n{brand_disclaimer_gu}",
        "x_en": "The {category} portion of the {company} IPO is fully subscribed: {category_x}x ({asof}). Overall {total_x}x.\nSource: {source_exchange}. {brand_link}\n{risk_x}",
        "creative": {
          "headline": "{category} Fully Subscribed",
          "subline": "{company} IPO",
          "points": [
            "{category} {category_x}x",
            "Overall {total_x}x",
            "Closes {close_date}"
          ]
        }
      },
      "ghost": {
        "en_long": "The {category} portion of the {company} IPO is fully subscribed.\n\n{category}: {category_x}x · Overall: {total_x}x\n\nData: {source_exchange}, as of {asof}.\n{risk_en}",
        "en_short": "{company} IPO: {category} portion fully subscribed ({category_x}x); overall {total_x}x. Data: {source_exchange}, {asof}.\n{risk_en}",
        "gu_short": "{company} IPO: {category} portion પૂરેપૂરો subscribe ({category_x}x); કુલ {total_x}x. Data: {source_exchange}, {asof}.\n{risk_gu}",
        "x_en": "{company} IPO: {category} portion fully subscribed ({category_x}x); overall {total_x}x. Data: {source_exchange}, {asof}.\n{risk_x}",
        "creative": {
          "headline": "{category} Fully Subscribed",
          "subline": "{company} IPO",
          "points": [
            "{category} {category_x}x",
            "Overall {total_x}x",
            "Data: {source_exchange}"
          ]
        }
      }
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "New template drafted 2026-12-11. Gujarati needs a native speaker's check."
  },
  {
    "stageKey": "_shared",
    "name": "Shared lines (risk, disclaimer, calls to action, hashtags, banned words)",
    "timing": null,
    "content": {
      "risk_en": "Investments in securities market are subject to market risks. Read the RHP carefully, including risk factors, before investing.",
      "risk_gu": "Securities market માં રોકાણ market risk ને આધીન છે. રોકાણ પહેલાં RHP અને risk factors ધ્યાનથી વાંચો.",
      "risk_x": "Market risks apply. Read the RHP before investing.",
      "brand_disclaimer": "InvestoYard (Safal Capital Services Pvt. Ltd.) distributes IPO applications and does not give investment advice. This is not a recommendation to apply.",
      "brand_disclaimer_gu": "InvestoYard (Safal Capital Services Pvt. Ltd.) IPO application નું distribution કરે છે અને investment advice આપતું નથી. આ apply કરવાની ભલામણ નથી.",
      "brand_cta": "Apply through InvestoYard: {brand_link}",
      "brand_cta_gu": "InvestoYard મારફતે apply કરો: {brand_link}",
      "ghost_cta": "Full details: RHP on SEBI / NSE / BSE websites.",
      "ghost_cta_gu": "વધુ details માટે SEBI / NSE / BSE website પર RHP જુઓ.",
      "footer_brand": "Read the RHP carefully. Investments are subject to market risks. | InvestoYard",
      "footer_ghost": "Read the RHP carefully. Investments are subject to market risks.",
      "hashtags_brand": "#IPO #InvestoYard #{company_tag}IPO #IPOIndia",
      "hashtags_ghost": "#IPO #{company_tag}IPO #IPOIndia #StockMarketIndia",
      "banned_en": [
        "multibagger",
        "multi-bagger",
        "sure shot",
        "sure-shot",
        "guaranteed",
        "guarantee",
        "assured returns",
        "listing gain",
        "listing gains",
        "gmp",
        "grey market",
        "gray market",
        "kostak",
        "sauda",
        "jackpot",
        "double your money",
        "must apply",
        "risk-free",
        "risk free",
        "free money"
      ],
      "banned_gu": [
        "ગેરંટી",
        "ગેરન્ટી",
        "પાકો નફો",
        "ચોક્કસ નફો",
        "જેકપોટ",
        "ગ્રે માર્કેટ",
        "કોસ્ટક",
        "સોદા"
      ]
    },
    "needsNativeCheck": true,
    "source": "drafted",
    "notes": "The distributor disclaimer is a DRAFT: compliance must supply or approve the exact wording. brand_cta (\"Apply through InvestoYard\") needs compliance approval against the no-recommendation rule."
  }
];
