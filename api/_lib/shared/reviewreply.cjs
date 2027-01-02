/* The pool of 50 ready-made public replies to guest reviews (Reviews page -> "Suggested" reply), and how one is picked.
 * Shared module: the browser gets it as O.reviewreply, the tests load it with require. See docs/notes/review-replies.md.
 *
 *   POOL                       the 50 replies: {id, mood, topic, text}
 *   read(text, opts)           what a review talks about -> {mood, topics, issue, problem, empty, public}
 *   order(review, ctx)         the pool entries that are true for this review, best first (ids)
 *   fill(id, vars)             the finished text
 *   usedIn(text)               the pool entry a posted reply came from, or null
 *
 * Rules (Arnob, 2026-12-30): first name where it fits, at least one detail from the review, match the guest's length,
 * the brand only now and then, never the same closing sentence in consecutive replies. For complaints the guest's
 * experience comes first, and no reply says something was fixed: only a person who knows it was adds that.
 *
 * Placeholders: {name} first name, always ", {name}" at the end of a sentence so it can drop out when there is no name;
 * {brand} the operator's brand; {city} and {kl} the building's city ("Kuala Lumpur" and "KL"); {issue} what went
 * wrong as a subject ("the hot water") and {problem} as a fault ("the trouble with the hot water").
 */
/* i18n:off  guest-facing text, kept as written in every app language */
var POOL = [
  /* ---- happy guests, nothing more specific ---- */
  { id: 1, mood: 'good', topic: 'general', text: "Thank you for such a lovely review, {name}! Knowing that your time with us became a memorable part of your {city} trip makes us incredibly happy. It was an absolute pleasure having you, and we'd love to be part of your next visit too." },
  { id: 2, mood: 'good', topic: 'homely', text: "There's something particularly rewarding about hearing that our guests felt comfortable from the moment they arrived. We're so pleased you enjoyed your time here, {name}. Whenever your travels bring you back to {kl}, you'll have a familiar place waiting for you." },
  { id: 3, mood: 'good', topic: 'general', text: "What a wonderful message to receive! You've genuinely made our day. We enjoyed hosting you just as much as you enjoyed staying with us. Hopefully, this was the first of many visits to {brand}." },
  { id: 4, mood: 'good', topic: 'relax', text: "A little time away from everyday life can make such a difference. We're delighted that our apartment gave you the opportunity to slow down, unwind and enjoy your stay. It would be wonderful to have you back for another relaxing escape." },
  { id: 5, mood: 'good', topic: 'general', text: "Reading your review brought a big smile to our faces, {name}. So much care goes into preparing for each arrival, and hearing how much you enjoyed the experience makes it all worthwhile. Until we meet again, happy travels!" },
  { id: 21, mood: 'good', topic: 'general', text: "Thank you, {name}! It was a pleasure having you with us, and we're so glad you enjoyed your stay. See you again soon, we hope." },
  { id: 22, mood: 'good', topic: 'general', text: "Kind words like yours stay with us long after check-out. Thank you for choosing us, and for taking a moment to tell us about your stay. We'd be happy to have you here whenever you're next this way." },
  { id: 23, mood: 'good', topic: 'general', text: "You've left us smiling, {name}! We loved having you here, and it's wonderful to know that you had such a good time. Your next trip to {kl} already has a place to begin." },
  { id: 24, mood: 'good', topic: 'general', text: "Some guests make hosting feel easy, and you were one of them. Thank you for your kind words and for choosing {brand}. We'd be glad to open the door to you again." },
  { id: 25, mood: 'good', topic: 'recommend', text: "There's no better introduction than a happy guest. Thank you for recommending us, {name}! We'd love to welcome you back, along with anyone you send our way." },
  /* ---- a rating with no words ---- */
  { id: 26, mood: 'good', topic: 'wordless', text: "Thank you for the wonderful rating, {name}! We're so pleased you enjoyed your stay. It would be lovely to see you again the next time you're in town." },
  { id: 27, mood: 'good', topic: 'wordless', text: "A rating like yours is a lovely thing to find. Thank you for staying with {brand}. Wherever you're off to next, travel safely." },
  /* ---- something specific the guest liked ---- */
  { id: 6, mood: 'good', topic: 'clean', text: "Our housekeeping team will be especially happy to read your kind words. They take great pride in preparing each apartment, and it means a lot when guests notice those little details. Thank you for recognising their efforts. We'd be delighted to look after you again." },
  { id: 28, mood: 'good', topic: 'clean', text: "Walking into a spotless apartment sets the tone for the whole stay, so we're delighted that it stood out for you, {name}. Our housekeeping team puts real care into every room, and your words are a lovely reward. Fresh sheets and a warm welcome will be ready whenever you return." },
  { id: 29, mood: 'good', topic: 'clean', text: "Clean, fresh and ready for you: that's exactly how we want every stay to begin. Thank you for noticing, {name}! We hope to have you back before long." },
  { id: 7, mood: 'good', topic: 'nearby', text: "It sounds like you made the most of your time in {city}! We're happy that having so much within easy reach helped you explore the city at your own pace. There's always something new to discover in {kl}, and we'd love to host you on your next adventure." },
  { id: 30, mood: 'good', topic: 'location', text: "A good location leaves more time for everything else. We're pleased that it worked so well for you, {name}. Next time, we hope you'll find a few new corners to explore." },
  { id: 31, mood: 'good', topic: 'location', text: "Right where you needed to be, by the sound of it! Thank you for the kind words about the location. We'll be in the same handy place whenever you need us." },
  { id: 8, mood: 'good', topic: 'view', text: "We can certainly understand why you enjoyed the view so much. There's something special about watching {city} come alive as the evening sets in. We're glad you got to enjoy it during your stay and hope you'll return for a few more evenings overlooking the city." },
  { id: 32, mood: 'good', topic: 'view', text: "That view still makes us stop and look too, {name}! We're so happy you had the chance to enjoy it. We think it deserves a second visit." },
  { id: 33, mood: 'good', topic: 'view', text: "A good view has a way of slowing everything down, even in the middle of a busy city. Thank you for sharing what you loved about your stay. We hope you'll be back to enjoy it all over again." },
  { id: 9, mood: 'good', topic: 'team', text: "Your appreciation for our team means more than you might realise, {name}. We'll make sure they see your message. Knowing that their assistance made your trip easier and more enjoyable is something they'll be proud of. We look forward to seeing you again!" },
  { id: 34, mood: 'good', topic: 'team', text: "Looking after guests like you is the best part of what we do, {name}. Your kind words about the team mean a great deal to all of us. We'll be here to help on your next stay too." },
  { id: 35, mood: 'good', topic: 'team', text: "Being well looked after should come with every stay, and we're so glad you felt it did with yours, {name}. Thank you for saying so. Just say hello when you're next in {kl}." },
  { id: 10, mood: 'good', topic: 'arrival', text: "After a journey, even the smallest inconvenience can feel exhausting, so we're pleased that everything went smoothly for you upon arrival. Thank you for being so lovely to communicate with throughout your stay. We'd happily welcome you back anytime." },
  { id: 36, mood: 'good', topic: 'checkin', text: "Arriving should be the simple part of any trip, and it's good to know that it was for you, {name}. We wanted you to be able to put your bags down and start enjoying your time here right away. You'll already know the way when you come back." },
  { id: 37, mood: 'good', topic: 'checkin', text: "An easy arrival is the best way to begin a trip! Thank you for letting us know that everything went to plan. Your next check-in can't come soon enough." },
  { id: 11, mood: 'good', topic: 'comfort', text: "A good night's sleep makes exploring a busy city so much more enjoyable! We're glad you found the apartment comfortable and could return each evening to a space where you could properly rest. We hope to have you with us again on your next trip." },
  { id: 38, mood: 'good', topic: 'comfort', text: "Comfort is high on our list, so your review is a joy to read, {name}. We're glad you had somewhere cosy to settle into. It will feel just as cosy the next time you stay." },
  { id: 12, mood: 'good', topic: 'photos', text: "We know how important it is to arrive somewhere and find exactly what you were expecting. Hearing that the apartment lived up to your expectations is such a lovely compliment. Thank you for placing your trust in us, {name}. We'd be very happy to host you again." },
  { id: 39, mood: 'good', topic: 'pool', text: "A swim at the end of a busy day is hard to beat! We're so happy you enjoyed the pool, {name}. Don't forget to pack your swimwear for next time!" },
  { id: 40, mood: 'good', topic: 'facilities', text: "It's often the practical things that make a stay feel easy. We're glad you had what you needed during your time with us, {name}. Make yourself at home again on your next trip." },
  { id: 41, mood: 'good', topic: 'space', text: "It's a treat to have room to unpack, spread out and properly relax. We're delighted that the apartment gave you plenty of it, {name}. There'll be just as much space for you next time." },
  { id: 42, mood: 'good', topic: 'value', text: "Good value means coming away genuinely happy with your stay, and we're so pleased you felt that way, {name}. Thank you for choosing {brand} out of so many places to stay. We'd love to make your next trip just as worthwhile." },
  { id: 43, mood: 'good', topic: 'design', text: "An apartment should look lovely and feel just as good to come home to. Thank you for appreciating the design, {name}! We hope it feels every bit as inviting the next time you walk in." },
  /* ---- who was travelling ---- */
  { id: 13, mood: 'good', topic: 'children', text: "Travelling with children comes with its own little challenges, so it's especially lovely to hear that your family settled in comfortably and enjoyed your time together. We hope you took home some beautiful memories of {city}. Our doors are always open to your family." },
  { id: 44, mood: 'good', topic: 'family', text: "Family trips are the ones people talk about for years, so thank you for letting us be part of yours, {name}. We're so happy that everyone enjoyed their time at the apartment. Give our best to the whole family, and come back soon!" },
  { id: 14, mood: 'good', topic: 'friends', text: "It sounds like you and your friends had a fantastic time together! We're delighted that the apartment gave everyone enough space to relax, catch up and enjoy each other's company. When the next group trip comes around, we hope {brand} makes it into your plans again." },
  { id: 15, mood: 'good', topic: 'anniversary', text: "Thank you for choosing to spend such a special occasion with us. We're genuinely happy that we could play a small part in creating some lovely memories for you both. Wishing you many more beautiful moments together, and hopefully another stay with us along the way." },
  { id: 45, mood: 'good', topic: 'occasion', text: "What a lovely reason to travel, and what a joy to be part of it! Thank you for celebrating with us, {name}. We hope the year ahead brings you plenty more to celebrate, and perhaps another visit too." },
  { id: 16, mood: 'good', topic: 'long', text: "When you're away from home for a while, having somewhere familiar and comfortable to return to each day becomes particularly important. We're grateful that you chose us for your extended stay and delighted that you felt at home here. It would be a pleasure to have you back whenever you need a place in {kl}." },
  { id: 17, mood: 'good', topic: 'short', text: "Your visit may have been brief, but it was certainly lovely having you here! We're pleased you enjoyed the time you spent with us. Hopefully, your next trip allows you to stay a little longer and experience even more of the city." },
  { id: 18, mood: 'good', topic: 'returning', text: "Seeing your name on another reservation was such a pleasant surprise, {name}! There's no greater compliment for us than a guest choosing to return. Thank you for continuing to trust us with your stays in {city}. We're already looking forward to the next one." },
  /* ---- a good stay with something to improve ---- */
  { id: 19, mood: 'mixed', topic: 'issue', text: "We really appreciate you sharing both the highlights of your stay and the areas where we could have done better. Your comments about {issue} are particularly helpful, and we'll take them into consideration as we improve. We're glad you enjoyed your time with us overall and would love the opportunity to make your next stay even better." },
  { id: 46, mood: 'mixed', topic: 'issue', text: "Thank you for such a fair review, {name}. You were right to mention {issue}, and we're sorry that not every part of your stay was as it should have been. Next time, we'd like you to have only good things to report." },
  { id: 47, mood: 'mixed', topic: 'general', text: "Thank you for the kind review, {name}! We're delighted that you enjoyed your time with us. If there's one thing that would have made it even better, we'd love to hear about it before your next visit." },
  /* ---- a stay that went wrong ---- */
  { id: 20, mood: 'low', topic: 'issue', text: "We're truly sorry that {problem} affected part of your stay, {name}. We understand how frustrating that must have been, especially when you were looking forward to enjoying your time away. Thank you for taking the time to share your experience. We hope you'll give us another opportunity to provide the comfortable, enjoyable stay you deserve." },
  { id: 48, mood: 'low', topic: 'issue', text: "This isn't the stay we wanted for you, {name}. We're sorry about {problem}, and we're grateful to you for telling us. We'd welcome the chance to look after you properly another time." },
  { id: 49, mood: 'low', topic: 'general', text: "We're sorry that your stay wasn't what you'd hoped for, {name}. You had every reason to expect better, and we understand your disappointment. Please message us directly so that we can hear more and talk about how to put it right." },
  { id: 50, mood: 'low', topic: 'general', text: "We read your review carefully, and we're sorry to have let you down, {name}. You chose {brand} for an easy, comfortable stay, and it's clear that we fell short of that. Thank you for telling us, and we hope to earn back your trust." }
];

/* ---------- reading a review ---------- */
/* Airbnb reviews arrive as "Public review: ... Private feedback: ...". Only the public part may shape a public reply. */
function publicText(t) {
  t = String(t || '').replace(/\r/g, '');
  var i = t.search(/(^|\n)\s*private feedback\s*:/i);
  if (i >= 0) t = t.slice(0, i);
  return t.replace(/(^|\n)\s*public review\s*:/gi, '$1').trim();
}
/* what guests liked: [topic, pattern]. English, with the commonest Malay / Indonesian words */
var LIKES = [
  ['returning', /\b(second|third|fourth|another) (time|stay|visit) (here|with|at)\b|\bstayed here (before|again)\b/i],
  ['anniversary', /\banniversary\b|\bhoneymoon/i],
  ['occasion', /\bbirthday\b|\bcelebrat/i],
  ['children', /\b(kids?|child|children|toddlers?|baby|babies|sons?|daughters?|anak-anak)\b/i],
  ['friends', /\b(my|our|with|of) friends\b|\bgirls'? trip\b/i],
  ['family', /\bfamil(y|ies)\b|\bkeluarga\b|\b(parents|grandparents|in-laws)\b/i],
  ['view', /\bviews?\b|\btwin towers?\b|\bpetronas\b|\bskyline\b|\bpemandangan\b/i],
  ['pool', /\b(swimming )?pool\b|\bkolam\b/i],
  ['clean', /\b(clean(ed|er|est|ing|liness)?|spotless|tidy|immaculate|hygienic|bersih)\b/i],
  ['nearby', /\bwalk(ing|able)?\b|\bnear(by)?\b|\bclose (to|by)\b|\bsteps (from|away)\b|\bminutes? (from|to|away)\b|\bdekat\b|\bstrategic\b/i],
  ['location', /\blocat(ion|ed)\b|\bconvenient(ly)?\b|\bcentral(ly)?\b|\blokasi\b/i],
  ['team', /\bhosts?\b|\bstaffs?\b|\bteam\b|\bresponsive\b|\bhelpful\b|\bfriendly\b|\bcommunicat\w*|\bhospitality\b|\bramah\b|\bresponsif\b/i],
  ['checkin', /\bcheck(ed)?[- ]?in\b|\b(easy|smooth|quick|seamless) arrival\b/i],
  ['comfort', /\bbeds?\b|\bslept\b|\bsleep\b|\bcomf(y|ortable|ortably)\b|\bcos(y|ier)\b|\bcozy\b|\bselesa\b|\bnyaman\b/i],
  ['homely', /\bcomf(y|ortable|ortably)\b|\bcos(y|ier)\b|\bcozy\b|\b(like|at|away from) home\b|\bhom(el)?y\b|\bselesa\b|\bnyaman\b/i],
  ['relax', /\brelax(ed|ing)?\b|\bunwind\b|\bgetaway\b|\bpeaceful\b|\bstaycation\b/i],
  ['photos', /\b(like|as|in|match\w*|than|same) (in |on )?(the |its |their )?(listing )?(photos?|pictures?|pics)\b|\bas (described|advertised|shown|expected)\b/i],
  ['space', /\bspacious\b|\broomy\b|\b(plenty|lots) of (space|room)\b|\b(big|large|huge) (apartment|unit|place|suite|space|rooms?)\b|\bluas\b/i],
  ['facilities', /\bkitchen\b|\bwash(ing machine|er)\b|\bamenit|\bfacilit|\bwell[- ]equipped\b|\bgym\b|\beverything (we|i|you) need/i],
  ['value', /\bvalue\b|\bworth\b|\baffordable\b|\breasonabl[ey]\b|\bgood price\b/i],
  ['design', /\bdesign(ed)?\b|\bdecor(ated|ation)?\b|\bstylish\b|\bbeautiful(ly)? (apartment|unit|place|suite|home|interior|decorated|furnished)\b|\bmodern\b|\binterior\b/i],
  ['recommend', /\brecommend/i]
];
/* what went wrong: [pattern, {issue}, {problem}, always]. "always": the words themselves are a complaint */
var ISSUES = [
  [/hot water|water heater/i, 'the hot water', 'the trouble with the hot water'],
  [/\bair[- ]?con\w*|\bA\/?C\b/i, 'the air conditioning', 'the trouble with the air conditioning'],
  [/door code|(could|did) ?n[o']t get in|locked out/i, 'getting into the apartment', 'the trouble getting into the apartment'],
  [/\bwi-?fi\b|\binternet\b/i, 'the Wi-Fi', 'the trouble with the Wi-Fi'],
  [/\bpark(ing)?\b/i, 'the parking', 'the trouble with parking'],
  [/\btowels?\b/i, 'the towels', 'the towels'],
  [/\block ?box\b|took a while to find|hard to find/i, 'finding your way in', 'the trouble finding your way in'],
  [/\bnois[ey]\b|\bloud\b/i, 'the noise', 'the noise', true],
  [/\blifts?\b|\belevators?\b/i, 'the lifts', 'the trouble with the lifts'],
  [/\bsmell\w*|\bmusky\b|\bmusty\b|\bodou?r\b/i, 'the smell', 'the smell'],
  [/look\w* (bigger|larger)|smaller than/i, 'the size of the apartment', 'the difference in size', true],
  [/\b(be|been|bit|too|little) (cheaper|expensive|pricey)\b|\boverpriced\b/i, 'the price', 'the price', true],
  [/\bhairs?\b|\bdust(y)?\b|\bdirty\b|\bstain(s|ed)?\b|\bclean\w*/i, 'the cleaning', 'the cleaning']
];
var NEG = /\b(not|no|never|\w+n't|(?:did|does|was|were|could|would|is|has|had|do)nt|cannot|unfortunately|except|dirty|dusty|stain\w*|broken|broke|stopped|dropped|issues?|problems?|disappoint\w*|smell\w*|musky|musty|slow|poor|bad|worse|worst|thin|better|clearer|wish|lack\w*|missing|weak|too|took (a|too|ages|hours|us|over)\b.*|traffic)\b/i;
/* ordinary praise that NEG would trip over */
var PRAISE = /\b(no|not a single|without|never) (any )?(issues?|problems?|complaints?|trouble|fuss|hassle)\b|\bnot (only|just|far)\b|\bno need\b|\bcould ?n['o]?t (have )?(ask|fault|be better|been better|recommend|be happier|have been)\w*|\b(even|much|far) better\b|\bbetter than (the |expected|i |we )\w*|\bcan(?:no|')?t wait\b|\bdid ?n['o]?t want to (?:leave|go)\b/gi;
/* "perfect for families" says who it would suit, not who came; "we will stay a second time" is a plan, not a past stay */
var NOT_US = /\b(good|great|perfect|ideal|suitable|excellent|nice|best|recommended) for (a |the |any |your )?(\w+ )?(famil(y|ies)|kids|children|friends|couples)\b|\b(family|kids?|child)[- ]friendly\b/gi;
var PLAN = /\b(will|would|hope|next)\b|'ll\b/i;
function read(text, o) {
  o = o || {};
  var t = publicText(text), likes = [], issue = null, neg = false;
  t.replace(/’/g, "'").split(/[.!?\n;]+|,?\s\b(?:but|however|although|though|except)\b/i).forEach(function (s) {
    if (!s || !s.trim()) return;
    var bad = NEG.test(s.replace(PRAISE, ' '));
    if (bad) neg = true;
    ISSUES.forEach(function (f) { if (!issue && (bad || f[3]) && f[0].test(s)) issue = f; });
    if (!bad) LIKES.forEach(function (l) { if (likes.indexOf(l[0]) < 0 && l[1].test(s.replace(NOT_US, ' ')) && !(l[0] === 'returning' && PLAN.test(s))) likes.push(l[0]); });
  });
  var stars = Number(o.stars) || 5;
  return { empty: !t, text: t, topics: likes, issue: issue ? issue[1] : null, problem: issue ? issue[2] : null, negative: neg, mood: stars <= 3 ? 'low' : issue || neg || stars === 4 && t ? 'mixed' : 'good' };
}

/* ---------- picking a reply ---------- */
var byId = {}; POOL.forEach(function (p) { byId[p.id] = p; });
/* the operator's city as the replies need it; none known: replies that name the city are left out */
function cityVars(city) { city = String(city || '').trim(); return city ? { city: city, kl: /^kuala lumpur$/i.test(city) ? 'KL' : city } : {}; }
function can(p, v) { return !/\{(city|kl)\}/.test(p.text) || !!v.city; }
/* more telling topics first, so a reply answers the most personal thing the guest said */
var RANK = ['returning', 'anniversary', 'occasion', 'children', 'friends', 'family', 'view', 'pool', 'team', 'arrival', 'clean', 'nearby', 'location', 'checkin', 'photos', 'design', 'space', 'comfort', 'homely', 'facilities', 'value', 'relax', 'recommend', 'long', 'short'];
/**
 * The replies that are true for this review, best first.
 *   review {text, stars}
 *   ctx {city, nights, returning (this guest stayed before), used: [ids used lately or showing on another review, newest first]}
 */
function order(review, ctx) {
  ctx = ctx || {};
  var rd = read(review.text, { stars: review.stars }), v = cityVars(ctx.city), t = rd.topics.slice(), want;
  if (ctx.returning && t.indexOf('returning') < 0) t.push('returning');
  if (ctx.nights >= 14) t.push('long');
  if (ctx.nights === 1) t.push('short');
  if (t.indexOf('checkin') >= 0 && t.indexOf('team') >= 0) t.push('arrival');
  if (t.indexOf('clean') >= 0 && rd.issue === 'the cleaning') t.splice(t.indexOf('clean'), 1);
  var rank = function (p) { /* lower is better; -1 = not true for this review */
    if (!can(p, v)) return -1;
    if (rd.mood === 'low') return p.mood !== 'low' ? -1 : p.topic === 'issue' ? (rd.issue ? 0 : -1) : rd.empty && p.id !== 49 ? -1 : 1;
    if (rd.mood === 'mixed' && (rd.issue || rd.negative)) return rd.issue ? (p.topic === 'issue' && p.mood === 'mixed' ? 0 : -1) : p.topic !== 'general' ? -1 : p.mood === 'mixed' ? 0 : p.mood === 'good' ? 50 : -1; /* a named complaint is always answered by name */
    if (p.mood === 'mixed') return rd.mood === 'mixed' && p.topic === 'general' ? 60 : -1;
    if (p.mood !== 'good') return -1;
    if (p.topic === 'wordless') return rd.empty ? 0 : -1;
    if (p.topic === 'general') return rd.empty && p.id !== 21 ? -1 : 50;
    if (t.indexOf(p.topic) < 0) return -1;
    return rd.empty ? 1 : RANK.indexOf(p.topic) + 1;
  };
  var used = (ctx.used || []).slice(0, 20), len = rd.text.length;
  var fits = POOL.map(function (p, i) { return { p: p, r: rank(p), i: i }; }).filter(function (x) { return x.r >= 0; });
  fits.forEach(function (x) {
    x.u = used.indexOf(x.p.id); x.fresh = x.u < 0 ? 0 : 1;        /* not used lately, before used */
    x.tier = x.fresh && x.u < 3 ? 2 : x.r >= 50 || (x.p.mood !== 'good' && x.p.topic !== 'issue') ? 1 : 0; /* what the guest said, before something general; the last three replies come last */
    x.fit = Math.abs(x.p.text.length - Math.max(110, Math.min(330, len * 1.2))); /* a short review gets a short reply */
  });
  return fits.sort(function (a, b) {
    return a.tier - b.tier || a.fresh - b.fresh || (a.fresh ? b.u - a.u : 0) || a.r - b.r || a.fit - b.fit || a.i - b.i;
  }).map(function (x) { return x.p.id; });
}

/* the finished text; vars {name, brand, city, issue, problem} */
function fill(id, vars) {
  vars = vars || {};
  var v = Object.assign({ brand: 'us' }, vars, cityVars(vars.city)), name = String(vars.name || '').trim();
  var s = byId[id].text.replace(/, \{name\}/g, function () { return name ? ', ' + name : ''; });
  return s.replace(/\{(brand|city|kl|issue|problem)\}/g, function (m, k) { return v[k] == null ? m : v[k]; });
}

/* which entry a posted reply came from: its last sentence, which no two entries share */
function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9{}]+/g, ' ').trim(); }
var TAILS = POOL.map(function (p) {
  var last = p.text.match(/[^.!?]+[.!?]$/)[0];
  return { id: p.id, parts: last.split(/, \{name\}|\{\w+\}/).map(norm).filter(function (x) { return x.length > 2; }) };
});
function usedIn(text) {
  var n = ' ' + norm(text) + ' ';
  var hit = TAILS.filter(function (t) { var at = 0; return t.parts.every(function (x) { var i = n.indexOf(' ' + x + ' ', at); if (i < 0) return false; at = i + x.length; return true; }); })[0];
  return hit ? hit.id : null;
}
/* i18n:on */

module.exports = { POOL: POOL, read: read, order: order, fill: fill, usedIn: usedIn, publicText: publicText };
