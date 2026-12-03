# What makes a product video ad sell: evidence with numbers

Literature sweep for the Greenlight paper ("learning what sells"). Every number below is copied from a page fetched on 2026-12-03 (Keenable; one author list via WebFetch); keys refer to rows in `ads.jsonl`. Industry and platform sources are marked [industry]; they are self-reported, usually observational, and often measure recall or CTR rather than sales.

## 1. How much of the effect is the creative?

- Creative is the largest single driver of advertising sales lift in household-panel meta-studies: 49% of sales lift from creative, 36% media, 15% brand (about 500 US CPG campaigns, 2016-Q1 2017) [ncs2017fivekeys]. For digital campaigns (video, display, mobile) the creative share is 56% vs media 30%; for TV, 37% vs 50%, because digital creative quality varies more. The 2023 update keeps creative at 49% of incremental sales [ncs2023fivekeys].
- Within-brand designs show the same thing once brand-level factors are held fixed: across 320 UK campaigns (20 brands, £653m), Ebiquity's model explains 86% of between-campaign variation and creativity is 70% of that (emotion 49%, fluency 21%); with nothing controlled, the emotion measure explains "almost none" [system1ebiquity2026habits]. This is the same logic as our within-brand pairs.
- Marketing-mix evidence on YouTube: creative features explain "more than 60%" of YouTube sales-contribution variation across 12 brands (4.4B impressions, $34.3M), poor-to-optimal creative "2x" ROI; top attributes include path to purchase (+4.4 pp ROI) and product in context (+2.7 pp US, +1.3 pp EMEA) [ekimetrics2025youtubecreative] (Google-sponsored, small n).
- Pretest-to-profit: the most creative and effective ads generate "more than four times as much profit" (about 450 Kantar Link ads matched to WARC ROI cases) [kantar2023artofproof].
- Caveat: the often-quoted ABCD "30% lift in short-term sales likelihood, 17% long-term brand contribution" [google2024abcds] comes from Kantar's Link AI scoring 11,000 ads on 180 features [kantar2021abcdvalidation], i.e. a model-predicted pretest outcome, not observed sales.

## 2. Hooks and the first seconds

- Meta/Nielsen: "up to 47% of the value in a video campaign was delivered in the first three seconds", up to 74% in the first ten; 65% of people who watch 3 s watch at least 10 s, 45% watch 30 s [meta2016videofeatures]. Early Facebook guidance: show brand or product imagery in the first few seconds [meta2015videobestpractices].
- TikTok: "90% of ad recall impact is captured within the first six seconds" [tiktok2024creativecodes].
- Academic: hook (first 3 s) features correlate with conversion per investment on large-scale platform data, no effect sizes in the abstract [zhang2026decodinghook]; joy and surprise early concentrate attention and reduce zapping [teixeira2012emotion]; feature clutter hurts and designed complexity helps stopping power (249 eye-tracked ads) [pieters2010stopping].
- Relevance: our single-shot clips are essentially all hook, so these results are the most directly applicable part of the creative literature.

## 3. Format: vertical, sound, native

- Meta split tests: 9:16 video with audio and safe-zone messaging had 34.5% lower cost per result than image ads (meta-analysis of 15 split tests); adding native Reels creative to business-as-usual gave 5% lower cost per result and 11% higher conversion rate (15 A/B tests, May 2022-Apr 2023) [meta2023reelsrp]. Direct-response Reels ad sets with vertical sound-on video: 4.8% lower CPA, 5.1% higher CTR, 2.9% higher CVR vs other video [meta2023reelsupdates].
- Sound-off legacy: 41% of Facebook video ads were "basically meaningless without sound"; captions +12% view time [meta2016videofeatures]. TikTok, by contrast, is sound-on (88% of users say sound is vital) [tiktok2024creativecodes].
- Implication: format effects are real but moderate (about 3-35%); format is a confound to hold constant in performer/non-performer comparisons.

## 4. Product and brand on screen

- Product on screen on TikTok: 65% increase in brand affinity, 25% uplift in recall [tiktok2024creativecodes]; creator ads showing product use watched longer, 24% view rate for product-use or comedy beauty ads [tiktok2022creatorcollab].
- Product in context is a top MMM driver on YouTube [ekimetrics2025youtubecreative]; generated product backgrounds on Meta catalog ads: 45% higher ROAS, 22% higher CVR, 36% higher CTR in one advertiser case [meta_fullbeauty].
- Strong ads "show the product continuously throughout", use product demos, and brand early [kantar2023artofproof]; ABCDs: "brand early, often, and richly" [google2024abcds]; System1: "Brand fast" [system1ebiquity2026habits].
- Counter-evidence: central on-screen brand positions raise zapping, while pulsing brand presence reduces it (31 commercials, ~2,000 viewers) [teixeira2010branding]; purchase intent rises when a positive peak follows a brand appearance (purchase-intent AUC 0.78) [mcduff2015facial]. "Brand early" means natural product presence, not a static centred logo.
- E-commerce: Amazon detail pages with a first shoppable video saw an average 24% sales increase (observational) [amazon2025productvideo]. In 23,001 e-commerce short videos (40 categories), product description, product demonstration, pleasure and aesthetics are key determinants of viewing duration, with category heterogeneity [guo2024esv]; process-oriented presentation beats static product display on engagement (3,661 videos plus three experiments), more so for utilitarian products [yang2026processreveal].
- Sales-validated: how engaging the product itself is in the frame (pe-score: engagement saliency weighted by detected product placement) predicts sales lift of about 20,000 TikTok influencer ads, identified from posting-time variation; engagement not tied to the product does not sell [yang2025engagementsells].

## 5. People, creators, UGC

- TikTok: creator ads 70% higher CTR and 159% higher engagement at equal CPM; posting from a creator account +59% engagement, +16% 6-s view-through [tiktok2025creatoradvantage]. Creator-partnered TikTok-made ads: +65% 2-s view rate, +91% 6-s view rate, +83% engagement, vs +12/+8/+12% without creators [tiktok2022creatorcollab].
- People early improve view metrics while text early hurts them: >90,000 campaigns, 1 trillion impressions, six platforms [cao2026videoadfeatures; thesis version cao2022videoads]; engagement rises with human presence in TikTok influencer ads [yang2025engagementsells]; ABCDs: feature people, show talent using the product [google2024abcds].
- Not universal: in a 2x2 experiment, user-made videos beat agency videos on trust only at low technical quality; at high quality the source effect on trust vanished [hautz2014ugv]. Part of the creator effect is account identity (halo), which a generated clip cannot copy.

## 6. Text and sound

- Text overlays increase view time and recall on TikTok [tiktok2024creativecodes]; captions +12% view time on Facebook [meta2016videofeatures]; but text and early text reduced view metrics across >90,000 campaigns, and text hurts in luxury yet helps in professional services [cao2026videoadfeatures]. Mixed and industry-dependent: treat on-screen text as a confound, not a known positive.
- Sound best practices carry 1.4x the share of impact of visual elements in YouTube MMMs [ekimetrics2025youtubecreative]. Our generated clips are silent, so audio effects are out of scope.

## 7. Length, pace, cuts

- Diminishing returns to length: 7-s ads almost as effective as 15-s on recall and 60% as effective as 30-s [varan2020length]. CTV: 15-s ads +46% site visits vs 30-s, 30-s ads +24% conversions [mntn2022adlength].
- Faster scene changes "draw viewers in early" [tiktok2024creativecodes]; visual variation related to Kickstarter funding (6,822 videos) [li2019videomining].
- Fast-moving ads are more memorable than slower ones (2,205 ads, 1,749 participants, long-term recall) [si2025admemorability].
- Story structure improves retention in 50k social video ads [yang2026vadstory]; single-shot generation cannot capture this, so state it as a limitation.

## 8. Fatigue and wear-out

- Meta: mean prior exposures per creative impression 4.2, >19% of impressions seen more than five times; at 4 repeated exposures conversion likelihood drops about 45%; fatigue guidance +8% conversion rate in high-fatigue cases [meta2023creativefatigue].
- Causal: 4 of 30 Yahoo campaigns wore out after 1-2 exposures, 10 showed little wear-out after 50 (2.8B impressions) [lewis2015wornout].
- TV ads show no systematic wear-out (a third up, a third down, a third flat); digital ads lose enjoyability (only 6% unchanged) [kantar_adsthatlast]; System1 sees no Star-rating decline with ad age and 0.9 test-retest correlation [system12025lifespan].
- Implication: run duration mixes intrinsic quality with fatigue, audience size and delivery; "stopped within 7 days" is the cleaner end of the label (cut-out, not wear-out) [kitada2022discontinuation].

## 9. Prediction from features: what is achievable

- Content-only predictors give small or modest gains: visual IDs in Baidu CTR model +1.46% CTR [yu2022visualctr]; multimodal video-ad CTR prediction r = 0.695 vs 0.487 baseline (with metadata) [ikeda2020videoctr]; Estonian brand TikTok (10k videos, 77 LLM-annotated variables): "modest but consistent gains" over account-size baselines and most variables unrelated to success [paekivi2026tiktok].
- Discontinuation (= run duration) is predictable from creative plus metadata on platform data: concordance 0.896 short-term, 0.939 long-term, 0.792 overall vs 0.531 baseline (1M creatives) [kitada2022discontinuation].
- Viewer-response models: ad liking AUC 0.85, purchase-intent change AUC 0.78 from webcam faces [mcduff2015facial].
- Leakage warning: a vendor's pooled creative-embedding classifier reached AUC 0.94 for high vs low CTR, then 0.36 within brand and objective [marxx2026similarity]. Our brand-held-out AUC 0.59 should be read against this: modest but not inflated by brand base rates; within-brand AUC on the 74 paired brands is the stricter test.
- Outcome-trained generation in industry gives a few percent: AgenticGen +2.72% CTR, +2.63% CVR on TikTok ads (DPO+GRPO over SFT) [bu2026agenticgen]; CutAgent trains planning on 70K CTR-labelled samples [huang2026cutagent]; both put the outcome signal into the planning/strategy layer, not the video model weights. SEED trains an ad generator against a learned memorability predictor and reports 44% higher memorability scores, measured by that predictor, not by fresh recall tests [si2025admemorability].

## 10. Ad-library run duration as a success signal

- Academic precedent: discontinuation timing is a modelled target (short-term cut-out vs long-term wear-out) on 1M creatives [kitada2022discontinuation]. Ad archives are widely used as research data for political ads (80,000+ Meta ads with spend and impressions [bar2024politicalads]; 800,000 ads across Facebook, Google, TikTok [papakyriakopoulos2022politicalads]), but commercial ads expose no performance fields, so duration is the only outcome-like signal.
- Base rates (vendor data, 237,138 Meta ads, 27,667 mostly e-commerce advertisers): median run 23 days, 24.8% stop within 7 days, 44.0% run 30+ days; industry moves medians from 12 days (apps) to 34 (sports), far more than format (video 23 vs image 22) [creaflow2026lifespan]. Our 7-day/30-day cut points sit at roughly the 25th and 55th percentiles of such a population.
- Validity evidence is mixed: across >46,000 video ads, US 5-Star ads ran 25% longer than 1-Star ads, but in the UK 5-Star ads ran 71 days vs 95 days [system12025lifespan] (brand video ads, quality from a pretest). We found no peer-reviewed study validating Meta Ad Library run duration against actual ROAS for commercial ads.

## 11. Generated / AI ads and their performance

- Mixed but often positive on clicks: AI-generated ad portfolio CTR 0.98% vs 0.65% human designer vs 0.78% aesthetics-only AI (live Instagram campaign; held 18 months later 3.38% vs 3.24%) [daviet2026genaivisual]; fully genAI-created ads up to +19% CTR in the field, genAI-modified no gain, AI disclosure -31.5% [lee2025visualgenai]; Meta image-generation feature +11% CTR, +7.6% CVR on average [meta2025andromeda, meta2025diversification].
- But "attention without conversion": in a randomised field experiment with >150 video ads, AI-generated video ads had higher CTR and retention but were less likely to convert than human-made ones [li2026attentionwithoutconversion]. GenAI personalized video ads raised engagement by 6-9 percentage points over personalized-image and generic-video baselines in a WhatsApp field experiment with a DTC eco-products brand [kapoor2025genaipersonalized]. Curated AI recreations of real ads matched originals on recall, brand choice and liking in a lab pretest [bellman2026pretesting].
- Implication for Greenlight: optimising toward attention proxies (CTR, retention, CLIP/LLM judges) can diverge from sales; training on advertiser-revealed keep/stop decisions is closer to the money, which is the paper's motivation, but the evidence that duration tracks ROAS is indirect.

## 12. What is NOT supported by evidence (or is contested)

- "UGC/lo-fi always beats polished": conditional on perceived authenticity and quality [hautz2014ugv]; Meta's own early guidance was "invest in production" [meta2015videobestpractices]. Platform creator numbers are CTR/engagement, not sales.
- "Brand as early and big as possible": prominent central branding increases skipping [teixeira2010branding].
- "On-screen text helps": mixed (TikTok/Meta positive on view time; large multi-platform study negative on view metrics, industry-dependent) [tiktok2024creativecodes, meta2016videofeatures, cao2026videoadfeatures].
- "Ads wear out fast so long-running ads are winners": wear-out is heterogeneous [lewis2015wornout]; TV ads often do not wear out [kantar_adsthatlast]; run duration and creative quality correlate inconsistently across markets [system12025lifespan].
- "AI-generated ads perform worse" or "better": depends on the metric; upper-funnel gains with possible conversion losses [li2026attentionwithoutconversion, lee2025visualgenai, daviet2026genaivisual, kapoor2025genaipersonalized].
- "Engagement means sales": engagement unrelated to the product does not lift sales [yang2025engagementsells]; most feature studies here measure views or engagement only [guo2024esv, yang2026processreveal, cao2026videoadfeatures].
- "Creative embeddings predict performance": pooled AUCs are inflated by brand/objective base rates [marxx2026similarity]; within-brand signal is small.
- Precise "share of sales due to creative" for small DTC brands on Meta: all share-of-effect numbers come from CPG/TV/YouTube brand campaigns.

## Not opened / left out
- Nielsen "47% of sales lift from creative" press figures: secondary sources only; primary NCS PDF used instead (49%, of which 47% quality and 2% context per MarketingCharts summary, not cited).
- Short-video commerce papers (ScienceDirect S0969698924004326; Tandfonline 10.1080/02650487.2020.1848986; MDPI JTAER 21(10):381, PDF fetch timed out): fetched text lacked author lists or results, not cited.
- Not inspected in time: Wiley cb.70021 (audiovisual complexity), Tandfonline 15252019.2023.2273253 (micro vs macro influencers and sales).
