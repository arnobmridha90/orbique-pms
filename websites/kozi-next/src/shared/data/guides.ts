// The Kozi guides: practical answers to what guests ask before they fly. Every fact links to a
// source at the end of its guide; check them again before changing a number here.
export type Guide = {
  slug: string; tag: string; title: string; h1: string; desc: string; lede: string;
  photo: { key: string; alt: string; pos?: string }; checked: string; html: string; sources: { name: string; url: string }[];
};

export const GUIDE_PAGES: Guide[] = [
  {
    slug: 'mdac-malaysia-digital-arrival-card', tag: 'Arrival',
    title: 'MDAC: the Malaysia Digital Arrival Card, step by step',
    h1: 'The MDAC <em>arrival card.</em>',
    desc: 'How to fill in the free Malaysia Digital Arrival Card (MDAC) before you land, who is exempt, and how to avoid fake MDAC websites that charge a fee.',
    lede: 'Most foreign visitors must submit the free Malaysia Digital Arrival Card online before they land. It takes a few minutes, and the only real website ends in imi.gov.my.',
    photo: { key: 'premium-b/10-klcc-window-view', alt: 'The Petronas Twin Towers by day from a Kozi suite window', pos: '50% 24%' },
    checked: 'December 2026',
    html: `<h2>What the MDAC is</h2>
<p>The Malaysia Digital Arrival Card (MDAC) is an online form from the Immigration Department of Malaysia. It replaces the paper arrival card. Most foreign visitors submit it before arriving by air, land or sea.</p>
<div class="g-note"><b>The MDAC is free.</b> The official form is at <a href="https://imigresen-online.imi.gov.my/mdac/main" rel="noopener">imigresen-online.imi.gov.my/mdac/main</a>. Any site that asks you to pay is not the Immigration Department.</div>
<h2>When to submit it</h2>
<p>Submit the MDAC within the 3 days before you arrive in Malaysia. Guides word this slightly differently, so check the exact window on the official portal when you fill it in.</p>
<h2>Step by step</h2>
<ol>
<li>Open the official portal at imigresen-online.imi.gov.my and choose the MDAC registration form.</li>
<li>Enter your details exactly as they appear in your passport.</li>
<li>Add your trip: arrival date, how you arrive (for example, your flight number) and your departure date.</li>
<li>Add your address in Malaysia. If you are staying with us, use the Kozi @ Vortex KLCC address from your booking confirmation.</li>
<li>Submit the form and keep the confirmation email or a screenshot on your phone.</li>
</ol>
<p>The form's fields can change, so follow what the portal shows on the day.</p>
<h2>Watch out for fake MDAC websites</h2>
<p>In January 2025 the Immigration Department warned travellers about a fraudulent MDAC website. Copycat sites charge a fee and sometimes appear as paid search ads above the real site. Check the address bar: the real site ends in <b>imi.gov.my</b>.</p>
<h2>Who doesn't need an MDAC</h2>
<p>Singapore citizens are exempt, as reported in 2023. Other exemptions, such as for diplomatic passport holders and Malaysian permanent residents, differ between sources. If you're not sure, check the official portal before you travel.</p>
<h2>Visas are a separate question</h2>
<p>The MDAC is not a visa. Visa-free stays depend on your nationality. Two rules worth knowing: the visa exemption for Indian citizens ends on 31 December 2026, so from 1 January 2027 they need an approved visa before they arrive. Chinese citizens can stay up to 30 days per visit without a visa, under an agreement in force since July 2025. Check your own country on the Immigration Department's website.</p>`,
    sources: [
      { name: 'Immigration Department of Malaysia: MDAC portal', url: 'https://imigresen-online.imi.gov.my/mdac/main' },
      { name: 'Bernama: Immigration Department warns of fake MDAC website', url: 'https://www.bernama.com/en/news.php?id=2379295' },
      { name: 'Malay Mail: Singaporeans not required to fill in the digital arrival card (2023)', url: 'https://www.malaymail.com/news/malaysia/2023/12/06/report-singaporeans-travelling-to-malaysia-not-required-to-fill-in-digital-arrival-card-says-saifuddin-nasution/106060' },
      { name: 'Wego: MDAC guide', url: 'https://blog.wego.com/mdac/' },
      { name: 'Immigration Department of Malaysia: MyVISA portal', url: 'https://malaysiavisa.imi.gov.my/' },
      { name: 'Envoy Global: Malaysia ends visa exemption for Indian nationals from January 2027', url: 'https://www.envoyglobal.com/news-alert/malaysia-ends-visa-exemption-for-indian-nationals-effective-january-2027/' },
      { name: 'The Star: Malaysia-China mutual visa-free travel (July 2025)', url: 'https://www.thestar.com.my/news/nation/2025/07/16/malaysia-china-mutual-visa-free-travel-begins-tomorrow' },
    ],
  },
  {
    slug: 'klia-to-kuala-lumpur-city-centre', tag: 'Getting here',
    title: 'KLIA to Kuala Lumpur city centre: train, Grab or taxi',
    h1: 'KLIA to the <em>city centre.</em>',
    desc: 'How to get from KLIA Terminal 1 or 2 to central Kuala Lumpur and KLCC: KLIA Ekspres fares (including the 1 January 2027 rise), Grab and airport taxi costs, and late-night options.',
    lede: 'Three good ways in from Kuala Lumpur International Airport: the KLIA Ekspres train, a Grab car or a prepaid taxi. Here is what each costs and when to pick it.',
    photo: { key: 'boutique/05-bedroom-window-view', alt: 'The city by day from a Kozi bedroom window' },
    checked: 'October 2026',
    html: `<h2>At a glance</h2>
<div class="g-table"><table>
<thead><tr><th>Option</th><th>Cost (adult)</th><th>Time</th><th>Best for</th></tr></thead>
<tbody>
<tr><td>KLIA Ekspres to KL Sentral</td><td>RM55 one way until 31 Dec 2026; RM65 from 1 Jan 2027</td><td>About 28 minutes, then a short ride on</td><td>Light luggage, daytime, avoiding traffic</td></tr>
<tr><td>Grab (ride-hailing app)</td><td>About RM65–100 off-peak; more at busy times</td><td>Depends on traffic</td><td>Families, heavy bags, door to door</td></tr>
<tr><td>Airport coupon taxi</td><td>About RM75–120 for a standard car</td><td>Depends on traffic</td><td>No app, paying a fixed price upfront</td></tr>
</tbody></table></div>
<p>The Grab and taxi figures are estimates from 2026 travel guides, not official tariffs.</p>
<h2>KLIA Ekspres</h2>
<p>The non-stop airport train runs from KLIA Terminal 1 and Terminal 2 to KL Sentral in about 28 minutes, with trains roughly every 20 minutes. It runs until about 1am.</p>
<div class="g-note"><b>Fares change on 1 January 2027.</b> Adults pay RM55 one way until 31 December 2026. From 1 January 2027 it is RM65 one way or RM118 return. Children aged 6 to 15 pay RM29 one way or RM53 return, and under-6s ride free.</div>
<p>From KL Sentral, take a Grab or a taxi to Kozi @ Vortex KLCC, or message us for the best train connection on your arrival day.</p>
<h2>Grab</h2>
<p>Grab is South-East Asia's main ride-hailing app. Book from the arrivals hall and meet the driver at the marked pick-up point. Prices rise at busy times, so compare with the train if the app shows a surge.</p>
<h2>Airport coupon taxi</h2>
<p>Buy a prepaid coupon at the taxi counter in arrivals. Prices are fixed by zone and car size, so you know the cost before you leave.</p>
<h2>Arriving late at night</h2>
<p>After the last train, a Grab or a coupon taxi is the way in. Just tell us your flight time, and we'll make sure your check-in works for a late arrival.</p>
<h2>Touch 'n Go card</h2>
<p>For trains and buses around the city, a Touch 'n Go card costs a RM10 issue fee plus the credit you load. You can buy one at the KLIA Ekspres counters and at convenience stores.</p>`,
    sources: [
      { name: 'paultan.org: KLIA Ekspres fares go up from 1 January 2027', url: 'https://paultan.org/2026/09/30/klia-ekspres-transit-fares-to-go-up-effective-january-1-kl-sentral-klia-rm65-one-way-rm118-return/' },
      { name: 'The Star: KLIA Ekspres, Transit fares up from Jan 1', url: 'https://www.thestar.com.my/news/nation/2026/10/01/klia-ekspres-transit-fares-up-from-jan-1' },
      { name: 'Wego: KLIA to Kuala Lumpur city guide', url: 'https://blog.wego.com/klia-to-kuala-lumpur-city/' },
      { name: 'Wikipedia: KLIA Ekspres', url: 'https://en.wikipedia.org/wiki/KLIA_Ekspres' },
      { name: 'Miss Lobang: KLIA to KL city transport guide 2026', url: 'https://www.misslobang.my/article/klia-to-kl-city-transport-guide' },
      { name: "Trip.com: Touch 'n Go card and eWallet", url: 'https://my.trip.com/guide/payments/touch-n-go-card-ewallet.html' },
    ],
  },
  {
    slug: 'halal-food-near-klcc', tag: 'Food',
    title: 'Halal food near KLCC and Jalan Sultan Ismail',
    h1: 'Eating halal <em>near KLCC.</em>',
    desc: 'How to tell halal-certified food in Malaysia (the JAKIM logo, not "pork-free"), and halal and Muslim-run places to start with near KLCC and Vortex KLCC.',
    lede: 'Malaysia is one of the easiest places in the world to eat halal. The one thing to know is how to read the signs, and where to start near Vortex KLCC.',
    photo: { key: 'premium-a/01-dining-and-living', alt: 'Dining table under rattan lamps in a Kozi Premier Suite' },
    checked: 'October 2026',
    html: `<h2>Look for the JAKIM logo, not "pork-free"</h2>
<p>Halal certification in Malaysia comes from JAKIM, the Department of Islamic Development. Certified restaurants display the JAKIM halal logo. A "pork-free" or "no pork" sign is not the same thing, and JAKIM has warned that such signs can mislead Muslim diners. When it matters to you, look for the logo at the counter.</p>
<div class="g-note"><b>Quick rule:</b> JAKIM logo means certified halal. "Muslim-owned" or "Muslim-run" usually means halal food but not always certification. "Pork-free" alone is not halal.</div>
<h2>Near KLCC</h2>
<ul>
<li><b>Suria KLCC</b>, the mall under the Twin Towers. Ahh-Yum in the Signatures Food Court (Level 2) is listed as halal-certified. Serai's central kitchen is halal-certified. Melur and Thyme serves no alcohol, drinks included.</li>
<li><b>Damascus</b> on Jalan Sultan Ismail, the same road as Vortex KLCC, is a Muslim-owned restaurant.</li>
<li><b>Mamak restaurants</b> on Jalan Ampang are Indian-Muslim restaurants, open late and good for roti canai and teh tarik.</li>
</ul>
<h2>Kampung Baru for Malay food</h2>
<p>Kampung Baru, across the river from KLCC, is the city's Malay village and a hub for Malay food such as nasi lemak. Many stalls take cash only, so carry small notes.</p>
<h2>Jalan Alor</h2>
<p>Jalan Alor's night market is famous, but most of its Chinese stalls are not halal. Check each stall before you order.</p>
<h2>Ask us</h2>
<p>Email us and we'll point you to halal places that suit your plans.</p>`,
    sources: [
      { name: 'Malaysiakini: JAKIM on "no pork" signs', url: 'https://malaysiakini.com/news/330459' },
      { name: 'Have Halal Will Travel: Ahh-Yum, Suria KLCC', url: 'https://www.havehalalwilltravel.com/halal-restaurants/detail/ahh-yum-suria-klcc' },
      { name: 'Seth Lui: Suria KLCC food guide', url: 'https://sethlui.com/suria-klcc-food-guide-malaysia/' },
      { name: 'Yelp: halal near Jalan Sultan Ismail', url: 'https://www.yelp.com/search?cflt=halal&find_loc=Jalan+Sultan+Ismail%2C+50250+Kuala+Lumpur' },
      { name: 'OpenRice: Malay food in Kampung Baru', url: 'https://my.openrice.com/en/klangvalley/article/6-malay-delicacies-in-kampung-baru-kl-a333' },
      { name: 'KL Foodie: best halal and Muslim-owned spots, 2025', url: 'https://klfoodie.com/10-best-halal-muslim-owned-food-spots-in-kl-pj-2025-guide/' },
    ],
  },
  {
    slug: 'things-to-do-near-klcc-with-kids', tag: 'Family',
    title: 'Things to do near KLCC with kids',
    h1: 'KLCC with <em>kids.</em>',
    desc: 'Family days around the Petronas Twin Towers: KLCC Park and its free playground and wading pool, Aquaria KLCC, Petrosains science centre, the Skybridge and the evening fountain show.',
    lede: 'The streets around the Petronas Twin Towers pack a lot for children into a small area, and some of the best parts are free. Here is where to start, and what to check before you go.',
    photo: { key: 'premium-b/01-living-room-day', alt: 'A Kozi Premier Suite living room in daylight' },
    checked: 'October 2026',
    html: `<h2>At a glance</h2>
<div class="g-table"><table>
<thead><tr><th>Place</th><th>Good for</th><th>Cost</th></tr></thead>
<tbody>
<tr><td>KLCC Park playground and wading pool</td><td>Burning off energy, all ages</td><td>Free</td></tr>
<tr><td>Lake Symphony fountain show</td><td>An easy evening treat</td><td>Free</td></tr>
<tr><td>Aquaria KLCC</td><td>A rainy day, little ones who love fish</td><td>Paid</td></tr>
<tr><td>Petrosains, The Discovery Centre</td><td>Curious school-age children</td><td>Paid</td></tr>
<tr><td>Petronas Twin Towers Skybridge</td><td>Older children who like heights</td><td>Paid, book ahead</td></tr>
</tbody></table></div>
<p>Hours and prices change, often with school holidays, so check each place's own website before you set out.</p>
<h2>KLCC Park</h2>
<p>The park at the foot of the towers is free and open every day. It has a large children's playground and a shallow wading pool for small children, plus a jogging track and plenty of shade. Travel guides list the wading pool as open from mid-morning to early evening, and some say it closes for cleaning on certain days, so bring swimwear but have a plan B.</p>
<div class="g-note"><b>Go early or late.</b> Mornings and late afternoons are cooler and the playground is quieter. In the middle of the day, the malls next door are the place to be.</div>
<h2>Lake Symphony fountain show</h2>
<p>In the evening the lake in front of Suria KLCC puts on a free fountain show with music and lights, with the lit towers behind it. Guides list shows at several times between about 7:30pm and 10pm. Times can vary, so check on the day. The esplanade by the lake is the best place to watch.</p>
<h2>Aquaria KLCC</h2>
<p>An indoor aquarium under the Kuala Lumpur Convention Centre, on the other side of KLCC Park from Suria KLCC. The highlight for most children is the long underwater tunnel with sharks and rays overhead. It is a good answer to an afternoon rainstorm. Buy tickets on the official website, aquariaklcc.com. Malaysians and visitors pay different prices, and the price can depend on the day.</p>
<h2>Petrosains, The Discovery Centre</h2>
<p>A hands-on science centre on Level 4 of Suria KLCC, the mall under the towers. Children can try a helicopter simulator, see an F1 car and explore the oil and gas story through interactive exhibits, and there is an area for younger children. Petrosains closes on some days in 2026, including some Mondays, and timed tickets can sell out in school holidays. Check the dates and book on petrosains.com.my.</p>
<h2>The Skybridge and the top of the towers</h2>
<p>The Petronas Twin Towers tour takes visitors to the Skybridge between the towers and to the observation deck near the top. It is unforgettable for older children, but slots are timed and sell out, and the towers are usually closed on Mondays. Book on the official ticket site, and read its rules on children's ages before you buy.</p>
<h2>A slower day in the suite</h2>
<p>Every Kozi suite has two bedrooms, a full kitchen and its own washing machine, so a family can take it slowly: breakfast in, a nap after the park, and dinner in front of the city lights. If you need a cot or a high chair, email us before you arrive and we'll tell you what we can arrange.</p>`,
    sources: [
      { name: 'Petrosains: admission and ticketing (2026 opening days)', url: 'https://petrosains.com.my/visit/admission-and-ticketing/' },
      { name: 'Little Day Out: Petrosains, The Discovery Centre at Suria KLCC', url: 'https://littledayout.com/petrosains-the-discovery-centre-at-suria-klcc-hands-on-fun-with-science' },
      { name: 'Wikipedia: Aquaria KLCC', url: 'https://en.wikipedia.org/wiki/Aquaria_KLCC' },
      { name: 'Trip.com: Aquaria KLCC location and how to get there', url: 'https://my.trip.com/guide/info/aquaria-klcc-location.html' },
      { name: 'Backpack and Snorkel: KLCC Park', url: 'https://backpackandsnorkel.com/Malaysia/KLCC-Park/' },
      { name: 'Backpack and Snorkel: Lake Symphony', url: 'https://backpackandsnorkel.com/Malaysia/Symphony-Lake-Water-Show/' },
      { name: 'Petronas Twin Towers: official tickets', url: 'https://eticket.petronastwintowers.com.my/' },
    ],
  },
  {
    slug: 'see-the-petronas-twin-towers-lit-up', tag: 'Night',
    title: 'Where to see the Petronas Twin Towers lit up at night',
    h1: 'The towers <em>after dark.</em>',
    desc: 'The best free and paid places to see and photograph the Petronas Twin Towers lit up at night: KLCC Park and Lake Symphony, Saloma Link bridge, KL Tower and rooftop bars, plus photo tips.',
    lede: 'The Petronas Twin Towers are at their best after dark, when the steel lights up silver over the city. These are the places to see them, from free spots on the ground to high ones.',
    photo: { key: 'boutique/10-klcc-night-view', alt: 'A Petronas tower lit up at dusk, seen from a Kozi Deluxe Suite' },
    checked: 'October 2026',
    html: `<h2>When to go</h2>
<p>Blue hour, the half hour or so just after sunset, is the best time for photos: the sky still has colour and the towers are already lit. Being close to the equator, Kuala Lumpur sees the sun set between about 7pm and 7:30pm all year. Several travel sites say the tower lights go off around midnight, so don't leave it too late.</p>
<h2>KLCC Park and the Lake Symphony</h2>
<p>The free, classic view. Stand on the esplanade by the lake behind Suria KLCC, where the towers rise straight above the water. In the evening the lake runs a free fountain show with music and lights. Guides list shows at several times between about 7:30pm and 10pm, and the towers reflect in the water between them. It gets busy near the main viewing point, so walk a little way along the lake for a cleaner frame.</p>
<div class="g-note"><b>Getting both towers in.</b> From the park you are very close, so you need a wide lens or your phone's 0.5x setting to fit both towers and the Skybridge in one shot.</div>
<h2>Saloma Link bridge</h2>
<p>The pedestrian bridge that joins Kampung Baru to the KLCC side of the river lights up at night with programmable LEDs, in colours that change for festivals such as Hari Raya and Deepavali. It is free, and it gives a view of the towers over the city with the bridge's own lights in the foreground. Pair it with dinner in Kampung Baru.</p>
<h2>From higher up</h2>
<ul>
<li><b>KL Tower.</b> The observation levels of the telecom tower on Bukit Nanas look across to the Twin Towers. Tickets cost more for foreign visitors than for Malaysians, so check the official prices before you go.</li>
<li><b>Rooftop bars.</b> Several hotels and towers around KLCC have rooftop bars that face the Twin Towers. Many have a dress code or a minimum spend, and the best tables are booked ahead. Check each venue's own page for opening hours and rules.</li>
<li><b>The Skybridge tour.</b> The tour inside the towers runs in the evening too, but you won't see the towers lit from inside them. For the view of them, stay outside.</li>
</ul>
<h2>From your window</h2>
<p>From the Deluxe Suite and some Premier suites at Kozi @ Vortex KLCC, you can see a Petronas tower lit up without leaving the suite. Each suite page on this site shows what its windows look out on, with real photos. If the view matters to you, choose your suite by its photos, or ask us before you book.</p>
<h2>Photo tips</h2>
<ul>
<li>Use night mode on your phone and rest it on a wall or railing to keep it still.</li>
<li>Turn the flash off. It lights the people in front of you, not the towers.</li>
<li>Shoot a few frames during the fountain show: the jets add movement in front of the towers.</li>
</ul>`,
    sources: [
      { name: 'Malaysia Travel (Tourism Malaysia): Saloma Bridge', url: 'https://www.malaysia.travel/explore/saloma-bridge' },
      { name: 'CIDB: Saloma Link, weaving together KLCC and Kampung Bahru', url: 'https://www.cidb.gov.my/saloma-link-weaving-together-klcc-and-kampung-bahru/' },
      { name: 'Backpack and Snorkel: Lake Symphony', url: 'https://backpackandsnorkel.com/Malaysia/Symphony-Lake-Water-Show/' },
      { name: 'Photography Life: Petronas Twin Towers photo spot', url: 'https://photographylife.com/photo-spots/petronas-twin-towers' },
      { name: 'EdgeProp: KL Tower reopens after restoration works (2025)', url: 'https://www.edgeprop.my/content/1912373/kl-tower-reopen-tomorrow-after-restoration-works' },
      { name: 'Travel and Destinations: photo spots in Kuala Lumpur', url: 'https://www.travelanddestinations.com/top-instagram-photography-spots-in-kuala-lumpur/' },
    ],
  },
  {
    slug: 'getting-around-kuala-lumpur', tag: 'Getting around',
    title: 'Getting around Kuala Lumpur: Grab, monorail, walkways and buses',
    h1: 'Getting around <em>KL.</em>',
    desc: 'How to get around Kuala Lumpur from KLCC and Bukit Bintang: Grab rides, the KL Monorail and Touch \'n Go card, the covered KLCC to Pavilion walkway, the GoKL city bus and Rapid KL passes.',
    lede: 'Kuala Lumpur is easy to get around once you know which option fits which trip. From Vortex KLCC most visitors use three things: Grab, the monorail and their own feet.',
    photo: { key: 'premium-a/10-kl-tower-view-night', alt: 'KL Tower lit blue at dusk, seen from a Kozi Premier Suite' },
    checked: 'October 2026',
    html: `<h2>At a glance</h2>
<div class="g-table"><table>
<thead><tr><th>Option</th><th>Best for</th><th>How you pay</th></tr></thead>
<tbody>
<tr><td>Grab</td><td>Door to door, groups, late nights, rain</td><td>In the app, card or cash</td></tr>
<tr><td>KL Monorail</td><td>Bukit Bintang, KL Sentral, avoiding traffic</td><td>Touch 'n Go card or a token</td></tr>
<tr><td>KLCC to Pavilion walkway</td><td>Walking between KLCC and Bukit Bintang out of the sun</td><td>Free</td></tr>
<tr><td>GoKL city bus</td><td>Short hops around the centre</td><td>Free for some riders, see below</td></tr>
</tbody></table></div>
<h2>Grab</h2>
<p>Grab is Southeast Asia's ride-hailing app, and it is how most visitors and locals get around KL. The app shows the price before you book, so there is no haggling, and you can pay by card in the app or in cash. It is the easiest way to reach places off the train lines, and the best choice for a family with bags.</p>
<div class="g-note"><b>Rush hour and rain cost more.</b> Prices go up and cars get scarce at peak times and in heavy rain. If a storm is coming, book before it starts.</div>
<h2>The KL Monorail</h2>
<p>The monorail runs above the streets of the city centre. Raja Chulan station is nearby, and the line runs through Bukit Bintang to KL Sentral, the city's main rail hub, where you change for the airport train and other lines. It is often quicker than a car at rush hour.</p>
<p>To ride, tap in and out with a Touch 'n Go card, or buy a single-journey token from the station machines. Keep a few ringgit of balance on the card: if it runs too low, the exit gate won't let you out until you top up. In May 2026 Prasarana, which runs Rapid KL, said it is bringing in tap-in with bank cards and phones, but check whether it has reached your station before relying on it.</p>
<h2>Walking: the KLCC to Pavilion walkway</h2>
<p>A covered, elevated walkway links the KLCC area with Pavilion Kuala Lumpur in Bukit Bintang, above the traffic. It opened in 2012, and long stretches of it are air-conditioned, which makes it the most comfortable way to walk between the two areas in the heat or the rain. Guides list it as open from early morning to late evening, so check the hours if you plan a late walk back.</p>
<p>Street-level walking in the city centre is fine for short distances, but pavements can be uneven and crossings long. In the middle of the day, the walkway and the malls are cooler.</p>
<h2>The GoKL city bus</h2>
<p>Kuala Lumpur City Hall (DBKL) runs the GoKL city buses on several loops through the centre, including Bukit Bintang. They are free for Malaysians. Since January 2025, non-Malaysians pay a fare on some routes, while children aged 12 and under ride free. The routes and fares have been under review in 2026, so check at the bus stop or on DBKL's site before you count on a free ride.</p>
<h2>Rapid KL day passes</h2>
<p>Rapid KL, which runs the monorail, LRT, MRT and city buses, sells unlimited-ride passes. The passes for visitors were renamed and repriced in 2026, and reports disagree on the current names and prices. If you plan several train trips a day, compare the passes on the official myrapid.com.my site with paying per trip.</p>
<h2>Taxis</h2>
<p>Metered taxis wait outside the big malls and stations. Agree that the meter will be used before you set off. For most trips Grab is simpler, because you see the price first.</p>
<h2>From the airport</h2>
<p>Getting to Kozi @ Vortex KLCC from KLIA has its own guide: <a href="/guides/klia-to-kuala-lumpur-city-centre/">KLIA to the city centre</a>.</p>`,
    sources: [
      { name: 'Malay Mail: KL trains and buses to allow credit cards for tap-in, tap-out (May 2026)', url: 'https://www.malaymail.com/news/malaysia/2026/05/22/coming-soon-kls-trains-buses-to-allow-credit-cards-for-tap-in-tap-out-prasarana-says-project-in-award-stage/220862' },
      { name: 'Rapid KL: tickets and fares', url: 'https://www.mrt.com.my/fare/' },
      { name: 'Paul Tan: GoKL, non-Malaysians to pay fare on three more routes from January 2025', url: 'https://paultan.org/2024/12/17/gokl-free-bus-service-non-malaysians-to-pay-fare-on-three-more-routes-fr-jan-2025-foc-for-kids-up-to-12yrs/' },
      { name: 'DBKL: GoKL', url: 'https://klccc.dbkl.gov.my/gokl-2/' },
      { name: 'Malay Mail: Rapid KL pass prices change from 1 January 2026', url: 'https://malaymail.com/news/malaysia/2025/12/16/rapid-kl-transport-passes-prices-go-up-from-jan-1-but-my50-pass-stays-at-rm50/202162' },
      { name: 'The Star (via PressReader): air-conditioned KLCC to Bukit Bintang walkway launched (2012)', url: 'https://www.pressreader.com/malaysia/the-star-malaysia/20120220/283716951291883' },
      { name: 'Backpack and Snorkel: the KLCC to Bukit Bintang walkway', url: 'https://backpackandsnorkel.com/Malaysia/Bukit-Bintang-Pedestrian-Walkway/' },
    ],
  },
  {
    slug: 'rainy-day-kuala-lumpur', tag: 'Rainy day',
    title: 'A rainy day in Kuala Lumpur: what to do near KLCC',
    h1: 'A rainy day <em>in KL.</em>',
    desc: 'When it rains in Kuala Lumpur and what to do near KLCC while it does: the covered walkway to Pavilion, Suria KLCC, Aquaria KLCC, Petrosains, the Islamic Arts Museum and tips for getting a Grab in the rain.',
    lede: 'Rain in Kuala Lumpur usually comes as a big afternoon storm that passes within an hour or two. Plan the outdoor parts of your day for the morning, and keep these indoor ideas near KLCC for when the sky opens.',
    photo: { key: 'boutique/06-tv-klcc-view', alt: 'The living room of a Kozi Deluxe Suite with the KLCC skyline outside' },
    checked: 'October 2026',
    html: `<h2>When it rains</h2>
<p>Kuala Lumpur has no true dry season. It can rain in any month, usually as a heavy thunderstorm in the afternoon or evening that clears again after an hour or two. The wettest stretch runs from about October to March. Between late September and early November, the Malaysian Meteorological Department (MetMalaysia) warns of frequent afternoon and late-evening thunderstorms.</p>
<div class="g-note"><b>Do the outdoor things first.</b> Mornings are usually the driest and coolest part of the day. Save the parks and street walks for then, and keep the afternoon for indoor plans.</div>
<h2>Stay dry between KLCC and Bukit Bintang</h2>
<p>The covered, elevated walkway between the KLCC area and Pavilion Kuala Lumpur keeps you out of the rain on the way to Bukit Bintang, and long stretches of it are air-conditioned. Pavilion and Suria KLCC, the mall under the Petronas Twin Towers, are big enough to fill an afternoon with shops, food courts and cinemas.</p>
<h2>Aquaria KLCC</h2>
<p>An indoor aquarium under the Kuala Lumpur Convention Centre, with an underwater tunnel where sharks and rays swim overhead. It is a favourite with children on a wet afternoon. Buy tickets on the official site, aquariaklcc.com. Malaysians and visitors pay different prices.</p>
<h2>Petrosains, The Discovery Centre</h2>
<p>A hands-on science centre on Level 4 of Suria KLCC, so you can reach it without going outside once you are in the mall. It closes on some days in 2026, so check petrosains.com.my before you go. There is more on both in our guide to <a href="/guides/things-to-do-near-klcc-with-kids/">KLCC with kids</a>.</p>
<h2>The Islamic Arts Museum Malaysia</h2>
<p>A quiet, beautiful museum near the Lake Gardens, with collections of manuscripts, textiles, ceramics and architecture models from across the Islamic world under painted domes. It is a short Grab ride from KLCC. Guides list it as open daily with an entrance fee for adults, but they disagree on the exact hours and prices, so check iamm.org.my before you go.</p>
<h2>Getting a ride in the rain</h2>
<p>Everyone wants a Grab when the rain starts, so prices go up and waits get longer. Book before the storm if you can see it coming. Otherwise, wait it out over a coffee: most storms ease within an hour or two. Where the monorail or the covered walkway goes where you need to be, it is often the quicker choice in the rain. Our <a href="/guides/getting-around-kuala-lumpur/">getting around KL</a> guide has the details.</p>
<h2>Or stay in</h2>
<p>A storm rolling in over the city is quite a sight from indoors. Every Kozi suite has a full kitchen, a smart TV and its own washing machine, so a rainy afternoon in can be a good one: dry the day's clothes, cook something simple, and watch the storm pass.</p>`,
    sources: [
      { name: 'New Straits Times: monsoon transition period until early November (MetMalaysia)', url: 'https://nst.com.my/amp/news/nation/2017/10/287886/monsoon-transition-period-until-early-november' },
      { name: 'Malay Mail: hot mornings, rainy afternoons, why Malaysia keeps getting thunderstorms (2026)', url: 'https://www.malaymail.com/news/malaysia/2026/08/03/hot-mornings-rainy-afternoons-why-malaysia-keeps-getting-thunderstorms-despite-the-dry-season/229721' },
      { name: 'Islamic Arts Museum Malaysia: visit us', url: 'https://iamm.org.my/visit-us' },
      { name: 'Petrosains: admission and ticketing (2026 opening days)', url: 'https://petrosains.com.my/visit/admission-and-ticketing/' },
      { name: 'Wikipedia: Aquaria KLCC', url: 'https://en.wikipedia.org/wiki/Aquaria_KLCC' },
      { name: 'Backpack and Snorkel: the KLCC to Bukit Bintang walkway', url: 'https://backpackandsnorkel.com/Malaysia/Bukit-Bintang-Pedestrian-Walkway/' },
    ],
  },
  {
    slug: 'thaipusam-batu-caves-2027', tag: 'Festival',
    title: 'Thaipusam 2027 at Batu Caves: date, getting there and what to expect',
    h1: 'Thaipusam at <em>Batu Caves.</em>',
    desc: 'Thaipusam 2027 falls on Friday 22 January, a public holiday in Kuala Lumpur and Selangor. How to get to Batu Caves from KLCC, the silver chariot procession, what to wear and how to handle the crowds.',
    lede: 'Thaipusam is one of the biggest festivals in Malaysia, and Batu Caves, just north of Kuala Lumpur, is its centre. In 2027 it falls on Friday 22 January, which makes a long weekend in the city.',
    photo: { key: 'premium-a/10-kl-tower-view-night', alt: 'KL Tower lit at dusk, seen from a Kozi suite' },
    checked: 'December 2026',
    html: `<h2>What Thaipusam is</h2>
<p>Thaipusam is a Hindu festival held on the full moon of the Tamil month of Thai, which falls between mid-January and mid-February. Devotees give thanks and fulfil vows to Lord Murugan. Many walk to the temple carrying milk pots or a decorated frame called a kavadi, and some have their skin pierced as an act of devotion. Visitors are welcome to watch, and entry to Batu Caves is free.</p>
<h2>The 2027 date</h2>
<p>Thaipusam 2027 falls on <b>Friday 22 January</b>. It is a public holiday in Kuala Lumpur, Selangor (where Batu Caves is), Putrajaya and several other states, so expect a busy long weekend from Thursday night to Sunday.</p>
<div class="g-note"><b>The crowds start before the day.</b> Celebrations build over several days, and the busiest hours at Batu Caves are usually the night before Thaipusam and the early morning of the day itself.</div>
<h2>The silver chariot procession</h2>
<p>A silver chariot usually leaves the Sri Maha Mariamman Temple, near Petaling Street in central Kuala Lumpur, about two days before Thaipusam. It travels slowly through the city to Batu Caves, with music and crowds along the route, and arrives the next day. The exact start time is announced by the temple shortly before the festival, so check local news in the week before.</p>
<h2>Getting to Batu Caves</h2>
<p>Batu Caves is north of the city centre. The easiest way in during the festival is the KTM Komuter train, which stops at Batu Caves station right next to the site. From KLCC, take a short Grab ride or the rail network to KL Sentral and change there. In past years KTM has run extra and all-night trains, and the government has offered free Komuter rides on the main days, but the 2027 schedule is only announced in January.</p>
<p>Roads around Batu Caves are closed or jammed at peak times. If you take a Grab, ask to be dropped a little way out and walk the rest. You still need to tap your Touch 'n Go card or scan a QR code at the station gates, even on free-fare days.</p>
<h2>What to wear and bring</h2>
<ul>
<li>Cover your shoulders and knees: Batu Caves is a working temple.</li>
<li>Wear comfortable shoes. The main cave temple sits at the top of 272 brightly painted steps.</li>
<li>Bring water, a hat and sunscreen for the daytime, and keep bags small.</li>
<li>Watch your belongings in the crowds, and agree a meeting point if you are with children.</li>
</ul>
<h2>Being a good visitor</h2>
<p>Thaipusam is a religious event first. Give devotees carrying kavadi room to pass, ask before taking close-up photos of people, and don't block the steps or the procession route. Food and drink stalls line the area, and many serve free vegetarian food and drinks as offerings.</p>
<h2>Make a weekend of it</h2>
<p>With the Friday holiday, Thaipusam 2027 is a good reason for a long weekend in Kuala Lumpur. Spend one early morning at Batu Caves, then come back to the city for the rest. Our guides to <a href="/guides/getting-around-kuala-lumpur/">getting around KL</a> and <a href="/guides/see-the-petronas-twin-towers-lit-up/">seeing the Twin Towers lit up</a> help with the rest of the trip.</p>`,
    sources: [
      { name: 'Office Holidays: Thaipusam in Malaysia, 2027', url: 'https://www.officeholidays.com/holidays/malaysia/thaipusam' },
      { name: 'The Star: free Komuter rides to Batu Caves for Thaipusam (2026)', url: 'https://www.thestar.com.my/news/nation/2026/01/20/free-komuter-rides-to-batu-caves-for-thaipusam-on-jan-31-feb-1' },
      { name: 'Moovit: Thaipusam 2026 travel guide (KTM and shuttle services)', url: 'https://updates.moovit.com/service-alert-thaipusam-2026-travel-guide/' },
      { name: 'CelcomDigi Discover: guide to Thaipusam at Batu Caves', url: 'https://discover.celcomdigi.com/blog/guide-to-thaipusam-2026-at-batu-caves' },
    ],
  },
  {
    slug: 'chinese-new-year-kuala-lumpur-2027', tag: 'Festival',
    title: 'Chinese New Year 2027 in Kuala Lumpur: dates, lanterns and what stays open',
    h1: 'Chinese New Year <em>in KL.</em>',
    desc: 'Chinese New Year 2027 falls on Saturday 6 February, the Year of the Goat. Public holiday dates in Kuala Lumpur, where to see the lanterns at Thean Hou Temple and Petaling Street, what closes, and greetings to know.',
    lede: 'Chinese New Year is the biggest festival of the year for Malaysia\'s Chinese community, and Kuala Lumpur turns red and gold for weeks before it. In 2027 the first day falls on Saturday 6 February.',
    photo: { key: 'premium-a/10-kl-tower-view-night', alt: 'KL Tower lit at dusk, seen from a Kozi suite' },
    checked: 'December 2026',
    html: `<h2>The 2027 dates</h2>
<p>The first day of Chinese New Year 2027 is <b>Saturday 6 February</b>, which begins the Year of the Goat. The first and second days, 6 and 7 February, are public holidays in Kuala Lumpur. Because the second day falls on a Sunday, calendars expect Monday 8 February to be a replacement holiday, but check the official announcement before you plan around it.</p>
<p>New Year's Eve, Friday 5 February, is the night of the family reunion dinner. The celebrations then run for 15 days, ending with Chap Goh Mei on the fifteenth night.</p>
<h2>Where to see the lanterns</h2>
<ul>
<li><b>Thean Hou Temple:</b> a six-tiered Chinese temple on a hill south of the centre. In the weeks before and during the festival it is hung with thousands of red lanterns, and it is busiest and prettiest in the evening. Dress modestly and go early to avoid the biggest crowds.</li>
<li><b>Petaling Street and Chinatown:</b> shops sell lanterns, decorations, mandarin oranges and festive snacks in the run-up. It is lively in the evenings and on weekends before the holiday.</li>
<li><b>Across the city:</b> Kuala Lumpur City Hall (DBKL) hangs red and gold lanterns over major roads in the city centre, and the big malls, including those near KLCC and in Bukit Bintang, put up large displays with lion dance shows on some days.</li>
</ul>
<div class="g-note"><b>Lion dances are loud and lucky.</b> Drums and cymbals carry a long way. If you hear them in a mall or on a street, follow the sound: performances are short and free to watch.</div>
<h2>What closes</h2>
<p>Many family-run shops, Chinese restaurants and hawker stalls close for the first few days of the new year, and some for longer, while owners go home to their families. Malls, hotels, chain restaurants and most attractions stay open, often with shorter hours on the first day. The city centre is quieter than usual, and roads are clearer, as many residents travel out of Kuala Lumpur to their hometowns.</p>
<div class="g-note"><b>Travel before and after the holiday is busy.</b> Highways, buses and flights out of KL are packed in the days before New Year's Eve and when people return. If you are arriving or leaving then, book early and allow extra time.</div>
<h2>Greetings and customs</h2>
<ul>
<li>The common greeting is <b>"Gong Xi Fa Cai"</b> (wishing you prosperity), heard everywhere in Malaysia.</li>
<li>Red packets of money, called <b>ang pow</b>, are given to children and unmarried relatives. Visitors aren't expected to give them.</li>
<li>Mandarin oranges are a symbol of good luck and are often given in pairs.</li>
<li>Many Malaysians hold open houses during the festival, where friends of all backgrounds are welcome. If you are invited, bring a small gift such as oranges.</li>
</ul>
<h2>Make it a long weekend</h2>
<p>With the holiday falling across a weekend, Chinese New Year 2027 is a good time for a short city break in Kuala Lumpur: lanterns in the evening, quieter streets by day. Our guides to <a href="/guides/getting-around-kuala-lumpur/">getting around KL</a> and <a href="/guides/halal-food-near-klcc/">halal food near KLCC</a> help with the rest of the trip.</p>`,
    sources: [
      { name: 'Time and Date: holidays and observances in Malaysia, 2027', url: 'https://timeanddate.com/holidays/malaysia/2027' },
      { name: 'Office Holidays: Chinese New Year in Malaysia, 2027', url: 'https://www.officeholidays.com/holidays/malaysia/chinese-new-year' },
      { name: 'SAYS: public holidays and long weekends in 2027', url: 'https://says.com/my/lifestyle/here-are-all-the-public-holidays-and-long-weekends-in-2027' },
      { name: 'The Star: what to do at Thean Hou Temple during Chinese New Year', url: 'https://www.thestar.com.my/lifestyle/travel/2020/01/23/what-to-do-at-thean-hou-temple-in-kl-during-chinese-new-year' },
      { name: 'The Star: painting the town red with CNY decorations (2023)', url: 'https://www.thestar.com.my/news/nation/2023/01/05/painting-the-town-red-with-cny-decorations' },
    ],
  },
  {
    slug: 'ramadan-kuala-lumpur-2027', tag: 'Ramadan',
    title: 'Ramadan 2027 in Kuala Lumpur: dates, bazaars and tips for visitors',
    h1: 'Ramadan <em>in KL.</em>',
    desc: 'Ramadan 2027 is expected to start on Monday 8 February in Malaysia. When to go to the Ramadan bazaars in Kampung Baru and near Jalan TAR, how to get there from KLCC, what stays open and how to be a good guest.',
    lede: 'Ramadan is a lovely time to eat in Kuala Lumpur. Every afternoon, streets fill with food stalls, and at sunset the whole city sits down together. In 2027 it is expected to start on Monday 8 February.',
    photo: { key: 'superior/10-city-night-view', alt: 'Kuala Lumpur city lights at night from a Kozi suite' },
    checked: 'December 2026',
    html: `<h2>The 2027 dates</h2>
<p>Ramadan 2027 is expected to begin on <b>Monday 8 February</b> and last 29 or 30 days, with Hari Raya Aidilfitri following around 10 March. The exact dates depend on the sighting of the moon and are announced officially shortly before, so they can move by a day.</p>
<p>This year Ramadan starts right after the first days of <a href="/guides/chinese-new-year-kuala-lumpur-2027/">Chinese New Year</a> (6 and 7 February), so you may see red lanterns and Ramadan stalls in the same week. Nuzul Al-Quran, around 24 February, is a public holiday in Kuala Lumpur.</p>
<h2>What happens each day</h2>
<p>During Ramadan, Muslims fast from dawn to sunset, without food or water. The fast is broken at sunset, called <b>buka puasa</b> or iftar, at about 7.30 pm in Kuala Lumpur. The hour before is the busiest of the day for food stalls, roads and Grab rides.</p>
<h2>The Ramadan bazaars</h2>
<p>A Ramadan bazaar, or <b>bazar Ramadan</b>, is a street of food stalls that opens every afternoon of the month. People buy food to take home for sunset, and everyone is welcome. Kuala Lumpur had around 40 of them in 2026. Two are easy to reach from KLCC:</p>
<ul>
<li><b>Kampung Baru (Jalan Raja Alang):</b> one of the best-known, in the old Malay quarter close to the Twin Towers. In 2026 the street was closed to cars for it from 3 pm to 8 pm daily. Take the LRT one stop from KLCC to Kampung Baru station and walk.</li>
<li><b>Jalan Tuanku Abdul Rahman (Jalan TAR) and Masjid India:</b> food plus festive shopping. As Hari Raya gets closer, stalls sell clothes, scarves and cookies late into the night. Masjid Jamek LRT station is close by.</li>
</ul>
<div class="g-note"><b>Go between about 4.30 and 6 pm.</b> Most stalls are ready by then, and the crowd peaks just before sunset. Kuala Lumpur City Hall (DBKL) sets the places and hours each year, so check the 2027 list nearer the time.</div>
<h2>What to try</h2>
<ul>
<li><b>Bubur lambuk:</b> a savoury, spiced rice porridge linked with Ramadan. Some mosques give it out free.</li>
<li><b>Murtabak:</b> stuffed, pan-fried flatbread with egg, onion and minced meat.</li>
<li><b>Ayam percik:</b> grilled chicken in a spiced coconut sauce.</li>
<li><b>Ikan bakar:</b> grilled fish, often stingray, with sambal.</li>
<li><b>Kuih:</b> small, colourful sweets, many made with coconut and palm sugar.</li>
</ul>
<p>Bring small notes, buy a little from several stalls, and take it back to eat. Our guide to <a href="/guides/halal-food-near-klcc/">halal food near KLCC</a> covers the rest of the year.</p>
<h2>What stays open</h2>
<p>Malls, attractions, trains and most hotels run through Ramadan. Many Muslim-owned restaurants and stalls close in the day and open towards sunset. Other restaurants, food courts and hotel restaurants generally serve as usual. Mosques that take visitors may shorten their visiting hours, so check first.</p>
<h2>Being a good guest</h2>
<ul>
<li>You are not expected to fast. It is polite not to eat, drink or smoke in the street in front of people who are fasting, so eat in a restaurant or in your suite.</li>
<li>Dress a little more modestly than usual around mosques and bazaars.</li>
<li>At a restaurant near sunset, book ahead. Popular buffets fill up, and tables turn all at once.</li>
<li>Allow extra time for Grab between about 5 and 7.30 pm.</li>
<li>Wish people <b>"Selamat berpuasa"</b> (happy fasting) during the month, and <b>"Selamat Hari Raya"</b> once it ends.</li>
</ul>
<h2>If you stay for Hari Raya</h2>
<p>Many people leave Kuala Lumpur for their hometowns, so the city is quieter for a few days, while highways, trains and flights are busy just before and after. Some shops and restaurants close on the first two days. Book travel early.</p>
<h2>A kitchen helps</h2>
<p>Every Kozi suite has a full kitchen and a dining table, which makes it easy to bring a bazaar dinner home, or to prepare <b>sahur</b>, the meal before dawn, if you are fasting on your trip.</p>`,
    sources: [
      { name: 'Wego: Ramadan 2027 in Malaysia, dates and bazaars', url: 'https://blog.wego.com/ramadan-in-malaysia/' },
      { name: 'Office Holidays: Hari Raya Aidilfitri in Kuala Lumpur, 2027', url: 'https://www.officeholidays.com/holidays/malaysia/kuala-lumpur/hari-raya-puasa' },
      { name: 'Time and Date: Nuzul Al-Quran in Malaysia', url: 'https://timeanddate.com/holidays/malaysia/nuzul-al-quran' },
      { name: 'DBKL: Jalan Raja Alang closure for the 2026 Ramadan bazaar', url: 'https://klccc.dbkl.gov.my/untuk-makluman-semua-acara-pada-minggu-ini-2/' },
      { name: 'The Star: Ramadan and Aidilfitri bazaar lots in Kuala Lumpur (November 2025)', url: 'https://www.thestar.com.my/metro/metro-news/2025/11/30/up-to-3500-lots-available-for-next-year039s-ramadan-and-aidilfitri-bazaars' },
      { name: 'Bernama: festive shopping at the Jalan TAR bazaar (March 2026)', url: 'https://bernama.com/en/general/news.php?id=2534483' },
      { name: 'Wonderful Malaysia: visiting Malaysia during Ramadan', url: 'https://www.wonderfulmalaysia.com/tips/visit-malaysia-during-ramadan-read-our-tips.htm' },
    ],
  },
];
