// ============================================================
//  TOMORROWS STUDIO · Road to Lapland · THE ONLY FILE YOU EDIT
//  Change a number or a line here, save, reload the page (Cmd+R).
//  Faster: in the page press E, click any number, type, press Enter.
//  (Shift+E forgets those typed changes and goes back to this file.)
// ============================================================
window.PITCH = {
  updated: "4.12. 18:30",

  // ---------- SALES: change these when something lands ----------
  n: {
    paid_eur: 215.9,         // CREEM live 18:04: three payments (99 + 99 + 17.90)
    paid_count: 3,           // paying customers
    orders: 12,              // film orders from people who asked
    // ---------- high-ticket (Henri's reply data, 17:25) ----------
    hi_mailed: 345,          // high-ticket mails sent (Henri's send log; his sheet says 243)
    hi_human: 31,            // humans who answered
    hi_yes: 23,              // of them said yes, send it
    hi_re: 16,               // of the yes: luxury real-estate brokers and developers
    hi_fast: "1.6",          // fastest yes, minutes
    hi_ticket_eur: 1490,     // price quoted per film (GP Bullhound, Tulos; Sotheby's 490 a film or 1,490 for four)
    // ---------- outreach ----------
    mails: 1128,             // shops that got their own film by cold e-mail
    calls: 40,               // Veikka's call log 10.39-16.41: 40 calls to 35 shops (Touko said 34)
    li_dms: 24,
    li_connects: 12,
    ig_dms: 20,
    opened: 81,
    watched: 28,
    // ---------- factory ----------
    films_thu: 32,
    films_now: 1682,
    parallel_now: 180,
    hour_now: 289,
    crashes: 0,
    ended: 1887,
    gpu_usd: "0.16",
    live_pages: 1680,
    cores_peak: 798,
    ltx: 12,
    gpu_slots: 30,
    ads: 10828,
    finetunes: 20            // video-model fine-tunes trained on Verda on Thursday (say "trained", never "our films use it")
  },

  // the one line over the globe (Touko 4.12.: "we landed meetings"; type names here if you want them)
  // ---------- who paid (scene "paid": their film full screen, their face, the amount; the total adds itself up) ----------
  paid: [
    { who: "M. L.", role: "Founder, 4th Lane", eur: 99,   at: "15:34", face: "media/face-monika.png", film: "lane-b", from: 6 },
    { who: "J. L.",   role: "CEO, Junction",     eur: 99,   at: "17:54", face: "media/face-jolle.png",  film: "paid-junction" },
    { who: "A.",            role: "Prodia",            eur: 17.9, at: "16:34", face: "media/face-akki.png",   film: "paid-prodia" }
  ],

  next: { monday: "Meetings next week." },

  // ---------- the bad films (scene 4), with their own AI voice ----------
  sad: ["media/sad-1.mp4", "media/sad-2.mp4", "media/sad-3.mp4"],

  // ---------- orders. cut = the 2.4 s clip in the fast cuts ----------
  orders: [
    { who: "JunctionX 2027",   at: "12:58", via: "WhatsApp", state: "paid",   cut: "media/fc-junction.mp4" },
    { who: "Wave Ventures",    at: "12:43", via: "WhatsApp", state: "sent",   cut: "media/fc-wave.mp4" },
    { who: "4th Lane",         at: "13:13", via: "WhatsApp", state: "paid",   cut: "media/fc-4thlane.mp4" },
    { who: "Prodia",           at: "12:50", via: "WhatsApp", state: "sent",   cut: "media/fc-prodia.mp4" },
    { who: "Based Collective", at: "13:42", via: "LinkedIn", state: "sent",   cut: "media/fc-based.mp4" },
    { who: "Nimble Fox",       at: "13:11", via: "WhatsApp", state: "ready",  cut: "media/fc-nimble.mp4" },
    { who: "Props",            at: "12:45", via: "WhatsApp", state: "sent",   cut: "media/fc-props.mp4" },
    { who: "Inspot",           at: "morning", via: "E-mail", state: "sent",   cut: "media/fc-inspot.mp4" },
    { who: "Lignum Medical",   at: "13:15", via: "WhatsApp", state: "making" },
    { who: "Liikamaa Invest",  at: "13:17", via: "WhatsApp", state: "making" },
    { who: "More Advisory",    at: "13:17", via: "WhatsApp", state: "making" },
    { who: "coachless.gg",     at: "14:49", via: "WhatsApp", state: "making" }
  ],

  // ---------- real estate fast cuts (last scenes) ----------
  recuts: [
    { who: "Private island · Sotheby's listing", cut: "media/fc-remmarholmen.mp4" },
    { who: "Hiiralankaari 24 · Sotheby's listing", cut: "media/fc-hiiralankaari.mp4" },
    { who: "Liisankatu 27 · Bo LKV listing", cut: "media/fc-liisankatu.mp4" },
    { who: "Aurora Village · Ivalo", cut: "media/fc-aurora.mp4" }
  ],
  // Henri's real reply cards (names hidden by him)
  replies: ["media/re-proof-7.png","media/re-proof-2.png","media/re-proof-8.png","media/re-proof-3.png","media/re-proof-6.png","media/re-proof-4.png"],

  // ---------- high-ticket names (shown as small chips; false hides them) ----------
  showNames: true,
  hi: ["Sotheby's Realty","GP Bullhound","Bo LKV","Nord LKV","Westhouse LKV","Strand Properties","Norsko Marine","Aurora Village","Tulos Advisors"],

  // ---------- what Touko says (N or ?notes shows it; never on the big screen) ----------
  beats: [
    { id: "ready", at: "0:00", say: "(press the arrow as you start to speak)" },
    { id: "land",  at: "0:00", say: "We are Tomorrows Studio: AI agents that find a business, research it and make its ad. When the challenge landed, we started the pipeline. 1,682 films." },
    { id: "send",  at: "0:10", say: "And we started sending. Eleven hundred cold mails, forty cold calls, LinkedIn, Instagram, WhatsApp." },
    { id: "bad",   at: "0:19", say: "Then people started replying. Because this is what we had sent. (let the film talk) Cool-looking films that fit nobody's niche." },
    { id: "said",  at: "0:28", say: "Niina: you can see right away it's made with AI. Minna: this doesn't look like us. Miika: was this an automated message? Can the speech be improved at all? Zero paid." },
    { id: "infra", at: "0:40", say: "And the pipeline behind it was falling apart: servers burning, GPUs sitting idle, requests getting lost. So we rebuilt it. 798 cores, 30 GPUs, 180 films at once." },
    { id: "fix",   at: "0:53", say: "We fixed the AI voices, rewrote the prompts, trained our own fine-tunes of the video model, and started again." },
    { id: "posts", at: "1:02", say: "With a new offer: tell us what you want a film of, pay only if you like it. Twelve orders in one afternoon." },
    { id: "hype",  at: "1:08", say: "This is what they look like now. (let it play)" },
    { id: "paid",  at: "1:16", say: "And they paid. Monika, founder of 4th Lane: 99 euros, eleven minutes after she got her film. Joel, CEO of Junction: 99. Akki from Prodia. Three paying customers on live CREEM: payment, tax, licence." },
    { id: "re",    at: "1:29", say: "And real estate pulled hardest. 23 said yes, sixteen of them luxury brokers, asking for films of their listings at fifteen hundred euros each." },
    { id: "world", at: "1:37", say: "Meetings start next week." },
    { id: "close", at: "1:42", say: "Every shop. Every listing. Every market. (let it build) We're not stopping here. We are Tomorrows Studio." }
  ]
};
