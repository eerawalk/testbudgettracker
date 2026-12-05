/**
 * Fable Dashboard - Biedronka Shopping List & Receipt Parser Module
 * Extracted from app.js for modularity and performance.
 */
(function(window) {
'use strict';

// ===== BIEDRONKA SHOPPING LIST AUTO-ALIGNMENT =====
        window.updateBiedronkaShoppingList = function(dieta) {
            const listGrid = document.getElementById('biedronkaListGrid');
            const listDesc = document.getElementById('biedronkaListDesc');
            const costSummary = document.getElementById('biedronkaCostSummary');
            if (!listGrid || !listDesc || !costSummary) return;

            let desc = '';
            let html = '';
            let summaryHtml = '';

            // Normalize diet input (numeric/string)
            const dVal = parseFloat(dieta) || 0;

            if (dVal > 0 && dVal <= 380) {
                // ~350 PLN: BUDGET z darami od rodziców (~75-80 zł/tydz. / 325-350 zł/mies. + amortyzowane suple)
                desc = '<strong>Dieta BUDGET z Darami (~75-80 PLN/tydz. / 325-350 PLN/mies.):</strong> Maksymalna oszczędność gotówkowa przy pełnym zachowaniu makro (2600 kcal, ~172g białka). Dary od mamy: jaja 30 szt (0 zł), płatki owsiane (0 zł od 28.08), ryż i kasza (0 zł). Zakupy stacjonarne: twaróg chudy 7x, kurczak filet z promo, warzywa mrożone, ziemniaki, banany.';
                html = `
                    <div>
                        <strong style="color:var(--green);"><i class="ph ph-gift"></i> Dary od Rodziców (0 zł gotówką):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Jaja wiejskie M/L: 30 szt. (wartość ~20 zł &rarr; <strong>0 zł</strong>)</li>
                            <li>Płatki owsiane górskie: 1 kg (wartość ~5,50 zł &rarr; <strong>0 zł</strong>)</li>
                            <li>Ryż biały / basmati: 0.5 kg (wartość ~3,50 zł &rarr; <strong>0 zł</strong>)</li>
                            <li>Kasza gryczana / jęczmienna: 0.3 kg (wartość ~2 zł &rarr; <strong>0 zł</strong>)</li>
                            <li>Opcjonalnie: ogórki kiszone / makrela Graal w sosie pom. (0 zł)</li>
                        </ul>
                        <strong style="color:var(--cyan); margin-top:6px; display:block;"><i class="ph ph-carrot"></i> Warzywa &amp; Owoce (Biedronka / Targ):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Brokuł mrożony 450 g: 4,99 zł (CENNIK 07.09)</li>
                            <li>Szpinak mrożony 450 g: 3,45 zł (CENNIK 21.08)</li>
                            <li>Kapusta kiszona 500 g: 4,50 zł</li>
                            <li>Ziemniaki polskie 2 kg: 6,00 zł (potas, sytość)</li>
                            <li>Banany (5 szt.): 5,00 zł (tylko po treningu)</li>
                            <li>Jabłka polskie 1 kg: 4,50 zł (przekąska)</li>
                            <li>Mrożone jagody 200 g: 4,00 zł (ORAC rano do owsianki)</li>
                        </ul>
                    </div>
                    <div>
                        <strong style="color:var(--purple);"><i class="ph ph-fish"></i> Białko &amp; Tłuszcze Kupowane (Biedronka):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Twaróg chudy 250 g: 7 &times; 3,50 zł (~24,50 zł; kazeina wieczorna)</li>
                            <li>Filet z piersi kurczaka: 0.75 kg z promo (15,00/kg &rarr; ~11,25 zł)</li>
                            <li>Wątróbka drobiowa (niedziela): 100 g (~1,50 zł; żelazo, B12, cholina)</li>
                            <li>Chleb żytni razowy 100%: 1 bochenek (~4,00 zł)</li>
                            <li>Pestki dyni + siemię lniane: porcja tygodniowa (~5,00 zł; cynk)</li>
                            <li>Oliwa Extra Virgin: 50 ml (~3,00 zł)</li>
                        </ul>
                        <strong style="color:var(--yellow); margin-top:6px; display:block;"><i class="ph ph-pill"></i> Suplementy Amortyzowane (OstroVit Smart):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Kreatyna 10g/dz: 12,24 zł/mc &middot; Magnez glicynian: 6,80 zł/mc &middot; D3+K2: 5,00 zł/mc (~24 zł/mc = ~5,50 zł/tydz.)</li>
                        </ul>
                    </div>
                `;
                summaryHtml = `
                    <span>Koszyk tygodniowy z darami (Biedronka + zapasy):</span>
                    <strong style="color:var(--green); font-size:0.95rem;">~75 - 80 PLN / tydz. (~325 - 350 PLN/mies.)</strong>
                `;
            } else if (dVal > 380 && dVal <= 550 || dVal === 0) {
                // ~475 PLN: BUDGET Bang-for-Buck bez darów (~110 zł/tydz. / ~475 zł/mies.) — DOMYŚLNY SSOT 2026-09-17
                desc = '<strong>Dieta BUDGET Bang-for-Buck 100% Samodzielna (~110 PLN/tydz. / ~475 PLN/mies.):</strong> Główny rekomendowany wariant (SSOT: <code>CENNIK_BUDGET.md</code> &amp; <code>KOSZYK_BANG_FOR_BUCK_SZCZEGOLY.md</code>). Pełne makro recomp (~2600 kcal / ~172g białka). Wszystkie produkty kupowane samodzielnie z promocji bez pomocy z zewnątrz.';
                html = `
                    <div>
                        <strong style="color:var(--purple);"><i class="ph ph-fish"></i> Białko Pełnowartościowe (~55 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Twaróg chudy 250 g: 7 &times; 3,50 zł (~24,50 zł; cena jedn. 14,00-14,36 zł/kg)</li>
                            <li>Jaja M/L: 30 szt. (~20,00 zł; 0,67 zł/szt)</li>
                            <li>Kurczak filet z piersi: 0.75 kg &times; 15,00 zł/kg promo (~11,25 zł)</li>
                            <li>Wątróbka drobiowa (niedziela): 100 g (~1,50 zł)</li>
                        </ul>
                        <strong style="color:var(--cyan); margin-top:6px; display:block;"><i class="ph ph-grain"></i> Węglowodany Złożone (~18 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Płatki owsiane górskie Vitanella 1 kg: 5,50 zł</li>
                            <li>Ziemniaki polskie: 2 kg &times; 3,00 zł/kg = 6,00 zł (potas)</li>
                            <li>Ryż biały / basmati: 0.5 kg &times; 7,00 zł/kg = 3,50 zł</li>
                            <li>Kasza jęczmienna / gryczana: 0.3 kg &times; 6,67 zł/kg = 2,00 zł</li>
                            <li>Chleb żytni razowy 100%: 1 bochenek = 4,00 zł</li>
                        </ul>
                    </div>
                    <div>
                        <strong style="color:var(--green);"><i class="ph ph-carrot"></i> Warzywa &amp; Owoce (~30 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Brokuł mrożony 450 g: 4,99 zł (CENNIK 07.09)</li>
                            <li>Kapusta kiszona 500 g: 4,50 zł (probiotyk)</li>
                            <li>Szpinak mrożony 450 g: 3,45 zł (CENNIK 21.08)</li>
                            <li>Marchew + cebula + czosnek: 5,00 zł</li>
                            <li>Banany: 5 szt. (~1 kg) = 5,00 zł (tylko po treningu)</li>
                            <li>Jabłka polskie: 1 kg (~6-7 szt) = 4,50 zł</li>
                            <li>Mrożone jagody / owoce leśne: 200 g = 4,00 zł (ORAC rano)</li>
                        </ul>
                        <strong style="color:var(--yellow); margin-top:6px; display:block;"><i class="ph ph-drop"></i> Tłuszcze Zdrowe &amp; Nasiona (~8 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Siemię lniane (ALA): 100 g (~2,00 zł)</li>
                            <li>Pestki dyni Bakador (cynk, magnez): 100 g (~3,00 zł)</li>
                            <li>Oliwa Extra Virgin / rzepak zimny: 50 ml (~3,00 zł)</li>
                        </ul>
                    </div>
                `;
                summaryHtml = `
                    <span>Koszyk 100% samodzielny (Biedronka cheapest-buy):</span>
                    <strong style="color:var(--green); font-size:0.95rem;">~110 PLN / tydz. (~475 PLN/mies. + 25 zł suple)</strong>
                `;
            } else if (dVal > 550 && dVal <= 680) {
                // ~628 PLN: STANDARD / PLUS z darami od rodziców (~145 zł/tydz. / 628 zł/mies.)
                desc = '<strong>Dieta STANDARD / PLUS z Darami (~145 PLN/tydz. / 628 PLN/mies.):</strong> Wariant rozszerzony o codzienny Skyr naturalny, sardynki w oleju/sosie (EPA/DHA) i świeże pomidory, przy zerowym koszcie jaj, ryżu, kasz i płatków (dary rodziców ~37 zł/tydz. = 0 zł). SSOT: <code>CENNIK.md</code> Wariant 2.';
                html = `
                    <div>
                        <strong style="color:var(--purple);"><i class="ph ph-fish"></i> Białko &amp; Ryby (Kupowane):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Twaróg chudy 250 g: 7 &times; 3,59 zł = 25,13 zł (CENNIK 16.09)</li>
                            <li>Skyr naturalny 150 g: 7 &times; 2,14 zł = 14,98 zł</li>
                            <li>Sardynki w puszce: 3 &times; 4,00 zł = 12,00 zł (1g EPA/DHA na puszkę)</li>
                            <li>Filet z piersi kurczaka: 0.75 kg = 11,25 zł</li>
                            <li>Wątróbka drobiowa: 100 g = 4,00 zł</li>
                        </ul>
                        <strong style="color:var(--green); margin-top:6px; display:block;"><i class="ph ph-gift"></i> Dary od Rodziców (0 zł):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Jaja M/L: 36 szt. (0 zł &middot; dary stałe)</li>
                            <li>Płatki owsiane: 0.7 kg (0 zł &middot; stałe od mamy od 28.08)</li>
                            <li>Ryż basmati + gryka (0 zł &middot; dary)</li>
                        </ul>
                    </div>
                    <div>
                        <strong style="color:var(--cyan);"><i class="ph ph-carrot"></i> Warzywa, Owoce &amp; Tłuszcze:</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Pomidory / ogórki: 15,00 zł</li>
                            <li>Brokuł mrożony (0.9 kg): 9,98 zł (2 szt.)</li>
                            <li>Kapusta kiszona + szpinak mrożony: 8,30 zł</li>
                            <li>Banany (10 szt.) + jabłka (7 szt.): 17,98 zł</li>
                            <li>Chleb żytni razowy (2 bochenki): 8,00 zł</li>
                            <li>Pestki dyni + oliwa EV + orzech brazylijski + siemię: 12,76 zł</li>
                            <li>Suplementy amortyzowane (kreatyna, magnez, D3, selen): ~8,15 zł/tydz. (35,28 zł/mc)</li>
                        </ul>
                    </div>
                `;
                summaryHtml = `
                    <span>Koszyk STANDARD z darami + suplementy:</span>
                    <strong style="color:var(--purple); font-size:0.95rem;">145.15 PLN / tydz. (628 PLN/mies.)</strong>
                `;
            } else if (dVal > 680 && dVal <= 850) {
                // ~788 PLN: STANDARD / PLUS 100% samodzielny (~182 zł/tydz. / 788 zł/mies.)
                desc = '<strong>Dieta STANDARD / PLUS Pełna Samodzielna (~182 PLN/tydz. / 788 PLN/mies.):</strong> Kompletny koszyk bez darów ze wszystkimi produktami kupowanymi stacjonarnie i online (jaja 36 szt, twaróg, skyr, sardynki, kurczak, chleb, kasze, warzywa, owoce, pestki, oliwa i suplementy). SSOT: <code>CENNIK.md</code> Wariant 1.';
                html = `
                    <div>
                        <strong style="color:var(--purple);"><i class="ph ph-fish"></i> Białko &amp; Nabiał (94 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Twaróg chudy 7x250g: 25,13 zł &middot; Jaja 36 szt: 24,12 zł</li>
                            <li>Skyr naturalny 7x150g: 14,98 zł &middot; Sardynki 3 puszki: 12,00 zł</li>
                            <li>Filet z piersi: 11,25 zł &middot; Wątróbka: 4,00 zł</li>
                        </ul>
                        <strong style="color:var(--cyan); margin-top:6px; display:block;"><i class="ph ph-grain"></i> Węgle &amp; Tłuszcze (28,70 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Chleb żytni (2 bochenki): 8,00 zł &middot; Ryż basmati: 4,16 zł</li>
                            <li>Ziemniaki: 2,10 zł &middot; Kasza gryczana: 1,68 zł</li>
                            <li>Pestki dyni 200g: 5,15 zł &middot; Oliwa EV: 4,20 zł</li>
                            <li>Orzech brazylijski: 2,63 zł &middot; Siemię lniane: 0,78 zł</li>
                        </ul>
                    </div>
                    <div>
                        <strong style="color:var(--green);"><i class="ph ph-carrot"></i> Warzywa &amp; Owoce (51,26 zł/tydz.):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Pomidory / ogórki: 15,00 zł &middot; Brokuł mrożony: 9,98 zł</li>
                            <li>Kapusta kiszona: 6,00 zł &middot; Szpinak mrożony: 2,30 zł</li>
                            <li>Banany (10 szt): 10,00 zł &middot; Jabłka (7 szt): 7,98 zł</li>
                        </ul>
                        <strong style="color:var(--yellow); margin-top:6px; display:block;"><i class="ph ph-pill"></i> Suplementy Amortyzowane (35,28 zł/mc):</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Kreatyna OstroVit 2kg: 12,24 zł/mc &middot; Magnez glicynian: 6,80 zł/mc</li>
                            <li>D3+K2 4000 IU: 5,00 zł/mc &middot; Orzechy selen: 11,25 zł/mc</li>
                        </ul>
                    </div>
                `;
                summaryHtml = `
                    <span>Pełny koszyk samodzielny + suplementy:</span>
                    <strong style="color:var(--purple); font-size:0.95rem;">182.10 PLN / tydz. (788 PLN/mies.)</strong>
                `;
            } else {
                // >= 850 PLN (np. 925 PLN: Biedronka Min. Oszczędnościowa 07.08.2026 / Własna kwota)
                desc = '<strong>Dieta Biedronka Min. Oszczędnościowa (~214 PLN/tydz. / 925 PLN/mies.):</strong> Historyczny koszyk weryfikowany paragonem Biedronka <strong>07.08.2026</strong> — twaróg chudy 7x250g (netto 22,88 po rabacie), pierś 25,49/kg, pestki dyni Bakador, szpinak/brokuł mrożony, płatki owsiane.';
                html = `
                    <div>
                        <strong style="color:var(--cyan);"><i class="ph ph-carrot"></i> Warzywa, Owoce &amp; Mrożonki:</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Szpinak mrożony 450 g: 3,45 zł (CENNIK 21.08)</li>
                            <li>Brokuł mrożony 450 g: 4,99 zł (CENNIK 07.09)</li>
                            <li>Marchew, burak, kapusta kiszona: 3.5 kg (~22.75 zł)</li>
                            <li>Banany: 3 kg (~14.97 zł) &middot; Jabłka / gruszki: 1.5 kg (~7.49 zł)</li>
                        </ul>
                        <strong style="color:var(--purple); margin-top:6px; display:block;"><i class="ph ph-folder"></i> Artykuły Suche:</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Płatki owsiane: 3 &times; 500 g (~14.97 zł)</li>
                            <li>Pestki z dyni Bakador 200 g: 7,35 zł</li>
                            <li>Kasza gryczana Plony Natury: 2 &times; 400 g (~7.98 zł)</li>
                            <li>Chleb żytni razowy: 2 bochenki (~9.98 zł)</li>
                        </ul>
                    </div>
                    <div>
                        <strong style="color:var(--purple);"><i class="ph ph-fish"></i> Białko, Nabiał &amp; Tłuszcze:</strong>
                        <ul style="margin:4px 0; padding-left:15px; line-height:1.4;">
                            <li>Jaja M/L: 30 szt. (~21.00 zł)</li>
                            <li>Twaróg chudy 250 g: 7 &times; 3,59 = ~25,13 zł (netto z rabatem 22,88 zł)</li>
                            <li>Filet z piersi kurczaka: 1.05 kg &times; 25,49/kg (~26.76 zł)</li>
                            <li>Sardynki Marinero: 3 &times; 110 g (~10.47 zł)</li>
                            <li>Kefir 1 kg + Mleko UHT: (~15.32 zł)</li>
                            <li>Oliwa EVOO (250 ml/wk): ~12.50 zł</li>
                        </ul>
                    </div>
                `;
                summaryHtml = `
                    <span>Koszyk weryfikowany paragonem Biedronka:</span>
                    <strong style="color:var(--yellow); font-size:0.95rem;">213.63 PLN / tydz. (925.01 PLN/mies.)</strong>
                `;
            }

            listDesc.innerHTML = desc;
            listGrid.innerHTML = html;
            costSummary.innerHTML = summaryHtml;
        };

// ===== INTERACTIVE BIEDRONKA SHOPPING BASKET & TEST PARAGONU ENGINE =====
// SSOT: 20_Health/CENNIK.md, CENNIK_BUDGET.md oraz KOSZYK_BANG_FOR_BUCK_SZCZEGOLY.md (2026-09-17)
window.defaultBiedronkaBasketItems = [
    { name: "Twaróg chudy Delikate 250g", qty: 7, qtyUnit: "op (250g)", price: 3.50, priceUnit: "/op", source: "Biedronka", note: "CENNIK: 3,50-3,59 zł/szt (16.09)" },
    { name: "Jaja M/L (wytłaczanka 30)", qty: 30, qtyUnit: "szt", price: 0.67, priceUnit: "/szt", source: "Biedronka", note: "Cholina & aminokwasy (0,67 zł/szt)" },
    { name: "Filet z piersi kurczaka (promo)", qty: 0.75, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "Cena promo 15 zł/kg (14.08)" },
    { name: "Wątróbka drobiowa (niedziela)", qty: 0.1, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "100g batch: żelazo, B12, cholina" },
    { name: "Płatki owsiane górskie", qty: 1.0, qtyUnit: "kg", price: 5.50, priceUnit: "/kg", source: "Biedronka", note: "Vitanella 1kg (lub 0 zł od mamy)" },
    { name: "Ziemniaki polskie", qty: 2.0, qtyUnit: "kg", price: 3.00, priceUnit: "/kg", source: "Biedronka", note: "Potas, sytość (3 zł/kg)" },
    { name: "Ryż biały / basmati", qty: 0.5, qtyUnit: "kg", price: 7.00, priceUnit: "/kg", source: "Biedronka", note: "Węgle przedtreningowe" },
    { name: "Kasza gryczana / jęczmienna", qty: 0.3, qtyUnit: "kg", price: 6.67, priceUnit: "/kg", source: "Biedronka", note: "Magnez, rotacja zbóż" },
    { name: "Chleb żytni razowy", qty: 1.0, qtyUnit: "szt", price: 4.00, priceUnit: "/szt", source: "Biedronka", note: "Razowy 100% (4 zł/bochenek)" },
    { name: "Brokuł mrożony 450g", qty: 1.0, qtyUnit: "op (450g)", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "Paragon 07.09: 4,99 zł (11,09 zł/kg)" },
    { name: "Kapusta kiszona", qty: 1.0, qtyUnit: "słoik (500g)", price: 4.50, priceUnit: "/op", source: "Biedronka", note: "Probiotyk, wit. C" },
    { name: "Szpinak mrożony 450g", qty: 1.0, qtyUnit: "op (450g)", price: 3.45, priceUnit: "/op", source: "Biedronka", note: "Paragon 21.08: 3,45 zł (7,67 zł/kg)" },
    { name: "Marchew + cebula + czosnek", qty: 1.0, qtyUnit: "zestaw", price: 5.00, priceUnit: "/tyg", source: "Biedronka / Targ", note: "Baza gotowania" },
    { name: "Banany", qty: 5, qtyUnit: "szt (~1kg)", price: 1.00, priceUnit: "/szt", source: "Biedronka", note: "Węgle potreningowe (1 zł/szt)" },
    { name: "Jabłka polskie", qty: 1.0, qtyUnit: "kg", price: 4.50, priceUnit: "/kg", source: "Biedronka", note: "Przekąska (~1,14 zł/szt)" },
    { name: "Mrożone jagody / owoce leśne", qty: 0.2, qtyUnit: "kg (200g)", price: 20.00, priceUnit: "/kg", source: "Biedronka", note: "ORAC superfoods rano do owsianki" },
    { name: "Siemię lniane", qty: 0.1, qtyUnit: "kg (100g)", price: 20.00, priceUnit: "/kg", source: "Biedronka", note: "Zakup 400g/4,45 zł - porcja tyg." },
    { name: "Pestki dyni Bakador", qty: 0.1, qtyUnit: "kg (100g)", price: 30.00, priceUnit: "/kg", source: "Biedronka", note: "Cynk, magnez (200g/7,35 zł)" },
    { name: "Oliwa Extra Virgin / rzepak zimny", qty: 0.05, qtyUnit: "L (50ml)", price: 60.00, priceUnit: "/L", source: "Biedronka", note: "10 ml obiad/kolacja" }
];

window.getBiedronkaItemsForDiet = function(dietaVal) {
    const dVal = parseFloat(dietaVal) || 475;

    if (dVal > 0 && dVal <= 380) {
        // ~350 PLN: BUDGET z darami od rodziców (~75-80 zł/wk)
        return [
            { name: "Twaróg chudy Delikate 250g", qty: 7, qtyUnit: "op (250g)", price: 3.50, priceUnit: "/op", source: "Biedronka", note: "CENNIK: 3,50-3,59 zł/szt (16.09)" },
            { name: "Jaja wiejskie M/L (dary od mamy)", qty: 30, qtyUnit: "szt", price: 0.00, priceUnit: "/szt", source: "Dary mamy", note: "Wartość rynkowa 20 zł &rarr; 0 zł" },
            { name: "Filet z piersi kurczaka (promo)", qty: 0.75, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "Cena promo 15 zł/kg (14.08)" },
            { name: "Wątróbka drobiowa (niedziela)", qty: 0.1, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "100g batch: żelazo, B12" },
            { name: "Płatki owsiane górskie (od mamy)", qty: 1.0, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Stałe od 28.08 &rarr; 0 zł" },
            { name: "Ziemniaki polskie", qty: 2.0, qtyUnit: "kg", price: 3.00, priceUnit: "/kg", source: "Biedronka", note: "Potas, sytość" },
            { name: "Ryż basmati (dary od mamy)", qty: 0.5, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Zapas rodziców &rarr; 0 zł" },
            { name: "Kasza gryczana / jęczmienna (dary)", qty: 0.3, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Zapas rodziców &rarr; 0 zł" },
            { name: "Chleb żytni razowy", qty: 1.0, qtyUnit: "szt", price: 4.00, priceUnit: "/szt", source: "Biedronka", note: "Razowy 100%" },
            { name: "Brokuł mrożony 450g", qty: 1.0, qtyUnit: "op (450g)", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "Paragon 07.09: 4,99 zł" },
            { name: "Kapusta kiszona", qty: 1.0, qtyUnit: "słoik (500g)", price: 4.50, priceUnit: "/op", source: "Biedronka", note: "Probiotyk" },
            { name: "Szpinak mrożony 450g", qty: 1.0, qtyUnit: "op (450g)", price: 3.45, priceUnit: "/op", source: "Biedronka", note: "Paragon 21.08: 3,45 zł" },
            { name: "Marchew + cebula + czosnek", qty: 1.0, qtyUnit: "zestaw", price: 5.00, priceUnit: "/tyg", source: "Biedronka / Ogródek", note: "Baza obiadu" },
            { name: "Banany", qty: 5, qtyUnit: "szt (~1kg)", price: 1.00, priceUnit: "/szt", source: "Biedronka", note: "Po treningu" },
            { name: "Jabłka polskie", qty: 1.0, qtyUnit: "kg", price: 4.50, priceUnit: "/kg", source: "Biedronka", note: "Przekąska" },
            { name: "Mrożone jagody / borówki", qty: 0.2, qtyUnit: "kg", price: 20.00, priceUnit: "/kg", source: "Biedronka", note: "ORAC superfoods rano" },
            { name: "Pestki dyni + siemię lniane", qty: 0.15, qtyUnit: "kg", price: 25.00, priceUnit: "/kg", source: "Biedronka", note: "Cynk, ALA" },
            { name: "Oliwa Extra Virgin / rzepak", qty: 0.05, qtyUnit: "L", price: 60.00, priceUnit: "/L", source: "Biedronka", note: "Tłuszcz zdrowy" }
        ];
    } else if (dVal > 380 && dVal <= 550) {
        // ~475 PLN: BUDGET Bang-for-Buck 100% samodzielny (~110 zł/wk)
        return JSON.parse(JSON.stringify(window.defaultBiedronkaBasketItems));
    } else if (dVal > 550 && dVal <= 680) {
        // ~628 PLN: STANDARD / PLUS z darami (~145 zł/wk)
        return [
            { name: "Twaróg chudy Delikate 250g", qty: 7, qtyUnit: "op (250g)", price: 3.59, priceUnit: "/op", source: "Biedronka", note: "CENNIK 16.09 (25,13 zł)" },
            { name: "Jaja M/L (dary mamy)", qty: 36, qtyUnit: "szt", price: 0.00, priceUnit: "/szt", source: "Dary mamy", note: "Dary stałe &rarr; 0 zł" },
            { name: "Skyr naturalny 150g", qty: 7, qtyUnit: "szt", price: 2.14, priceUnit: "/szt", source: "Biedronka", note: "CENNIK 15.08 (14,98 zł)" },
            { name: "Sardynki w oleju / sosie", qty: 3, qtyUnit: "puszki", price: 4.00, priceUnit: "/pusz", source: "Biedronka", note: "1g EPA/DHA na puszkę (12 zł)" },
            { name: "Kurczak filet z piersi", qty: 0.75, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "Promo 15 zł/kg (11,25 zł)" },
            { name: "Wątróbka drobiowa (niedziela)", qty: 0.1, qtyUnit: "kg", price: 40.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK 15.08 (4 zł)" },
            { name: "Chleb żytni razowy", qty: 2, qtyUnit: "szt", price: 4.00, priceUnit: "/szt", source: "Biedronka", note: "2 bochenki (8 zł)" },
            { name: "Płatki owsiane (od mamy)", qty: 0.7, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Od mamy od 28.08 (0 zł)" },
            { name: "Ryż basmati (od mamy)", qty: 0.52, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Dary (0 zł)" },
            { name: "Kasza gryczana (od mamy)", qty: 0.21, qtyUnit: "kg", price: 0.00, priceUnit: "/kg", source: "Dary mamy", note: "Dary (0 zł)" },
            { name: "Ziemniaki polskie", qty: 0.7, qtyUnit: "kg", price: 3.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (2,10 zł)" },
            { name: "Pomidory / ogórki", qty: 1.0, qtyUnit: "zestaw", price: 15.00, priceUnit: "/tyg", source: "Warzywniak", note: "Świeże warzywa (15 zł)" },
            { name: "Brokuł mrożony 450g", qty: 2, qtyUnit: "op", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "2 opakowania (9,98 zł)" },
            { name: "Kapusta kiszona", qty: 1, qtyUnit: "słoik", price: 6.00, priceUnit: "/słoik", source: "Biedronka", note: "CENNIK (6 zł)" },
            { name: "Szpinak mrożony 450g", qty: 1, qtyUnit: "op", price: 2.30, priceUnit: "/op", source: "Biedronka", note: "CENNIK (2,30 zł)" },
            { name: "Banany", qty: 10, qtyUnit: "szt", price: 1.00, priceUnit: "/szt", source: "Biedronka", note: "CENNIK (10 zł)" },
            { name: "Jabłka polskie", qty: 7, qtyUnit: "szt", price: 1.14, priceUnit: "/szt", source: "Biedronka", note: "CENNIK (7,98 zł)" },
            { name: "Pestki dyni Bakador", qty: 0.14, qtyUnit: "kg", price: 36.75, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (5,15 zł)" },
            { name: "Oliwa z oliwek Extra Virgin", qty: 0.07, qtyUnit: "L", price: 60.00, priceUnit: "/L", source: "Biedronka", note: "CENNIK (4,20 zł)" },
            { name: "Orzech brazylijski (selen)", qty: 0.035, qtyUnit: "kg", price: 75.00, priceUnit: "/kg", source: "Allegro Smart", note: "CENNIK (2,63 zł)" },
            { name: "Siemię lniane", qty: 0.07, qtyUnit: "kg", price: 11.13, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (0,78 zł)" }
        ];
    } else if (dVal > 680 && dVal <= 850) {
        // ~788 PLN: STANDARD / PLUS 100% samodzielny (~182 zł/wk)
        return [
            { name: "Twaróg chudy Delikate 250g", qty: 7, qtyUnit: "op (250g)", price: 3.59, priceUnit: "/op", source: "Biedronka", note: "CENNIK 16.09 (25,13 zł)" },
            { name: "Jaja M/L", qty: 36, qtyUnit: "szt", price: 0.67, priceUnit: "/szt", source: "Biedronka", note: "CENNIK 15.08 (24,12 zł)" },
            { name: "Skyr naturalny 150g", qty: 7, qtyUnit: "szt", price: 2.14, priceUnit: "/szt", source: "Biedronka", note: "CENNIK 15.08 (14,98 zł)" },
            { name: "Sardynki w oleju / sosie", qty: 3, qtyUnit: "puszki", price: 4.00, priceUnit: "/pusz", source: "Biedronka", note: "1g EPA/DHA na puszkę (12 zł)" },
            { name: "Kurczak filet z piersi", qty: 0.75, qtyUnit: "kg", price: 15.00, priceUnit: "/kg", source: "Biedronka", note: "Promo 15 zł/kg (11,25 zł)" },
            { name: "Wątróbka drobiowa", qty: 0.1, qtyUnit: "kg", price: 40.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK 15.08 (4 zł)" },
            { name: "Chleb żytni razowy", qty: 2, qtyUnit: "szt", price: 4.00, priceUnit: "/szt", source: "Biedronka", note: "2 bochenki (8 zł)" },
            { name: "Płatki owsiane Vitanella", qty: 0.7, qtyUnit: "kg", price: 9.98, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (6,99 zł)" },
            { name: "Ryż basmati", qty: 0.52, qtyUnit: "kg", price: 8.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (4,16 zł)" },
            { name: "Kasza gryczana", qty: 0.21, qtyUnit: "kg", price: 8.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (1,68 zł)" },
            { name: "Ziemniaki polskie", qty: 0.7, qtyUnit: "kg", price: 3.00, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (2,10 zł)" },
            { name: "Pomidory / ogórki", qty: 1.0, qtyUnit: "zestaw", price: 15.00, priceUnit: "/tyg", source: "Warzywniak", note: "Świeże warzywa (15 zł)" },
            { name: "Brokuł mrożony 450g", qty: 2, qtyUnit: "op", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "2 opakowania (9,98 zł)" },
            { name: "Kapusta kiszona", qty: 1, qtyUnit: "słoik", price: 6.00, priceUnit: "/słoik", source: "Biedronka", note: "CENNIK (6 zł)" },
            { name: "Szpinak mrożony 450g", qty: 1, qtyUnit: "op", price: 2.30, priceUnit: "/op", source: "Biedronka", note: "CENNIK (2,30 zł)" },
            { name: "Banany", qty: 10, qtyUnit: "szt", price: 1.00, priceUnit: "/szt", source: "Biedronka", note: "CENNIK (10 zł)" },
            { name: "Jabłka polskie", qty: 7, qtyUnit: "szt", price: 1.14, priceUnit: "/szt", source: "Biedronka", note: "CENNIK (7,98 zł)" },
            { name: "Pestki dyni Bakador", qty: 0.14, qtyUnit: "kg", price: 36.75, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (5,15 zł)" },
            { name: "Oliwa z oliwek Extra Virgin", qty: 0.07, qtyUnit: "L", price: 60.00, priceUnit: "/L", source: "Biedronka", note: "CENNIK (4,20 zł)" },
            { name: "Orzech brazylijski (selen)", qty: 0.035, qtyUnit: "kg", price: 75.00, priceUnit: "/kg", source: "Allegro Smart", note: "CENNIK (2,63 zł)" },
            { name: "Siemię lniane", qty: 0.07, qtyUnit: "kg", price: 11.13, priceUnit: "/kg", source: "Biedronka", note: "CENNIK (0,78 zł)" }
        ];
    } else {
        // >= 850 PLN (np. 925 PLN: Biedronka Min. Oszczędnościowa 07.08.2026 / Paragon)
        return [
            { name: "Płatki owsiane 500g", qty: 3, qtyUnit: "op (500g)", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "Paragon 07.08.2026" },
            { name: "Pestki z dyni Bakador 200g", qty: 1, qtyUnit: "op (200g)", price: 7.35, priceUnit: "/op", source: "Biedronka", note: "Paragon 07.08.2026" },
            { name: "Jaja M/L", qty: 30, qtyUnit: "szt", price: 0.70, priceUnit: "/szt", source: "Biedronka", note: "Wytłaczanka promo" },
            { name: "Twaróg chudy 250g", qty: 7, qtyUnit: "op (250g)", price: 3.59, priceUnit: "/op", source: "Biedronka", note: "CENNIK 16.09 (25,13 zł)" },
            { name: "Filet z piersi kurczaka", qty: 1.05, qtyUnit: "kg", price: 25.49, priceUnit: "/kg", source: "Biedronka", note: "Paragon 07.08: 0.510 kg = 13.00" },
            { name: "Sardynki pomidorowe Marinero", qty: 3, qtyUnit: "puszki", price: 3.49, priceUnit: "/pusz", source: "Biedronka", note: "3x 110g" },
            { name: "Kasza gryczana Plony Natury", qty: 2, qtyUnit: "op (400g)", price: 3.99, priceUnit: "/op", source: "Biedronka", note: "Paczka 400g" },
            { name: "Mleko UHT 1,5-2%", qty: 2, qtyUnit: "L", price: 3.99, priceUnit: "/L", source: "Biedronka", note: "Karton 1L" },
            { name: "Kefir naturalny", qty: 1.05, qtyUnit: "kg", price: 6.99, priceUnit: "/kg", source: "Biedronka", note: "Butelka 1 kg" },
            { name: "Masło orzechowe Go Vege", qty: 0.35, qtyUnit: "słoik (350g)", price: 22.21, priceUnit: "/kg", source: "Biedronka", note: "Amortyzacja" },
            { name: "Chleb żytni razowy", qty: 2, qtyUnit: "szt", price: 4.99, priceUnit: "/szt", source: "Biedronka", note: "100% razowy" },
            { name: "Szpinak mrożony 450g", qty: 1, qtyUnit: "op (450g)", price: 3.45, priceUnit: "/op", source: "Biedronka", note: "Paragon 21.08.2026" },
            { name: "Brokuł mrożony 450g", qty: 1, qtyUnit: "op (450g)", price: 4.99, priceUnit: "/op", source: "Biedronka", note: "Paragon 07.09.2026" },
            { name: "Marchew, burak, kapusta kiszona", qty: 3.5, qtyUnit: "kg", price: 6.50, priceUnit: "/kg", source: "Biedronka / Warzywniak", note: "Świeże" },
            { name: "Banany", qty: 3, qtyUnit: "kg", price: 4.99, priceUnit: "/kg", source: "Biedronka", note: "Wagowe" },
            { name: "Jabłka / gruszki", qty: 1.5, qtyUnit: "kg", price: 4.99, priceUnit: "/kg", source: "Biedronka", note: "Sezonowe" },
            { name: "Oliwa Extra Virgin (zużycie)", qty: 0.25, qtyUnit: "L", price: 49.98, priceUnit: "/L", source: "Biedronka", note: "250 ml/wk" },
            { name: "Sól, przyprawy", qty: 1, qtyUnit: "porcja", price: 3.00, priceUnit: "/tyg", source: "Biedronka", note: "Amortyzacja" }
        ];
    }
};

window.getBiedronkaBasketItems = function(dietaVal) {
    try {
        const curVal = dietaVal !== undefined ? dietaVal : (window.currentDieta || 925);
        const customKey = `biedronka_custom_basket_prices_${Math.round(curVal)}`;
        const saved = localStorage.getItem(customKey);
        if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
    } catch(e) {
        console.error("Error reading custom Biedronka prices:", e);
    }
    return window.getBiedronkaItemsForDiet(dietaVal);
};

window.renderBiedronkaBasketTable = function(dietaOverride) {
    const tbody = document.getElementById('biedronkaEditableBasketBody');
    if (!tbody) return;

    const currentVal = dietaOverride !== undefined ? dietaOverride : (window.currentDieta || 925);

    let items = window.getBiedronkaBasketItems(currentVal);

    let rowsHtml = '';
    let totalWeekly = 0;

    items.forEach((item, i) => {
        const itemWeeklyCost = item.qty * item.price;
        totalWeekly += itemWeeklyCost;

        const linkHtml = item.link 
            ? `<a href="${item.link}" target="_blank" style="color:var(--cyan); text-decoration:none;"><i class="ph ph-arrow-square-out"></i> ${item.linkText || 'Produkt'}</a>` 
            : `<span style="color:var(--muted);">${item.note || '-'}</span>`;

        rowsHtml += `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding: 6px 8px; font-weight: 600; color: var(--text);">${item.name}</td>
                <td style="padding: 6px 8px; text-align: right;">
                    <input type="number" class="b-qty-in" data-idx="${i}" value="${item.qty}" step="0.05" oninput="recalcBiedronkaBasketTable()" style="width: 58px; background: rgba(0,0,0,0.3); border: 1px solid var(--border); color: var(--text); border-radius: 4px; padding: 2px 4px; text-align: right; font-size: 0.72rem; outline: none; font-weight: bold;">
                    <span style="font-size: 0.65rem; color: var(--muted);">${item.qtyUnit || ''}</span>
                </td>
                <td style="padding: 6px 8px; text-align: right;">
                    <input type="number" class="b-price-in" data-idx="${i}" value="${item.price}" step="0.01" oninput="recalcBiedronkaBasketTable()" style="width: 62px; background: rgba(0,0,0,0.3); border: 1px solid var(--border); color: var(--text); border-radius: 4px; padding: 2px 4px; text-align: right; font-size: 0.72rem; outline: none; font-weight: bold;">
                    <span style="font-size: 0.65rem; color: var(--muted);">${item.priceUnit || ''}</span>
                </td>
                <td style="padding: 6px 8px; text-align: right; font-weight: bold; color: var(--green);" class="b-cost-val" id="bCost_${i}">
                    ${itemWeeklyCost.toFixed(2)} zł
                </td>
                <td style="padding: 6px 8px; color: var(--muted); font-size: 0.7rem;">${item.source || 'Biedronka'}</td>
                <td style="padding: 6px 8px; font-size: 0.7rem;">${linkHtml}</td>
            </tr>
        `;
    });

    tbody.innerHTML = rowsHtml;
    window.updateBiedronkaBasketTotalsDisplay(totalWeekly);
};

window.recalcBiedronkaBasketTable = function() {
    const qtyInputs = document.querySelectorAll('.b-qty-in');
    const priceInputs = document.querySelectorAll('.b-price-in');
    let totalWeekly = 0;

    qtyInputs.forEach((qtyInp, i) => {
        const priceInp = priceInputs[i];
        const qty = parseFloat(qtyInp.value) || 0;
        const price = parseFloat(priceInp?.value) || 0;
        const itemWeeklyCost = qty * price;
        totalWeekly += itemWeeklyCost;

        const costCell = document.getElementById(`bCost_${i}`);
        if (costCell) {
            costCell.textContent = `${itemWeeklyCost.toFixed(2)} zł`;
        }
    });

    window.updateBiedronkaBasketTotalsDisplay(totalWeekly);
};

window.updateBiedronkaBasketTotalsDisplay = function(totalWeekly) {
    const weeklyEl = document.getElementById('bTotalWeeklyCost');
    const monthlyEl = document.getElementById('bTotalMonthlyCost');
    const totalMonthly = totalWeekly * 4.33;
    window.currentCustomBiedronkaMonthly = totalMonthly;

    if (weeklyEl) {
        weeklyEl.innerHTML = `<strong style="color:var(--green); font-size:0.9rem;">${totalWeekly.toFixed(2)} zł / tyg.</strong>`;
    }
    if (monthlyEl) {
        monthlyEl.innerHTML = `Miesięcznie (&times;4.33): <strong style="color:var(--cyan); font-size:0.9rem;">${Math.round(totalMonthly)} PLN / mies.</strong>`;
    }
};

window.saveBiedronkaCustomPrices = function() {
    const qtyInputs = document.querySelectorAll('.b-qty-in');
    const priceInputs = document.querySelectorAll('.b-price-in');
    const curVal = window.currentDieta || 925;
    const items = window.getBiedronkaBasketItems(curVal);

    qtyInputs.forEach((qtyInp, i) => {
        const priceInp = priceInputs[i];
        if (items[i]) {
            items[i].qty = parseFloat(qtyInp.value) || 0;
            items[i].price = parseFloat(priceInp?.value) || 0;
        }
    });

    try {
        const customKey = `biedronka_custom_basket_prices_${Math.round(curVal)}`;
        localStorage.setItem(customKey, JSON.stringify(items));
        localStorage.setItem('biedronka_custom_basket_prices', JSON.stringify(items));
        if (typeof showToast === 'function') {
            showToast(`Zapisano Twoje ceny dla wariantu diety ${Math.round(curVal)} PLN!`, "success");
        }
    } catch(e) {
        console.error("Error saving custom prices:", e);
    }
};

window.resetBiedronkaPricesToDefault = function() {
    try {
        const curVal = window.currentDieta || 925;
        const customKey = `biedronka_custom_basket_prices_${Math.round(curVal)}`;
        localStorage.removeItem(customKey);
        localStorage.removeItem('biedronka_custom_basket_prices');
        window.renderBiedronkaBasketTable(curVal);
        if (typeof showToast === 'function') {
            showToast(`Przywrócono domyślne ceny dla wariantu ${Math.round(curVal)} PLN.`, "info");
        }
    } catch(e) {
        console.error("Error resetting prices:", e);
    }
};

window.applyCustomBiedronkaToBudget = function() {
    const customMonthly = Math.round(window.currentCustomBiedronkaMonthly || 925);
    const dietaSelect = document.getElementById('dietaSelect');
    if (dietaSelect) {
        dietaSelect.value = 'custom';
        const customInput = document.getElementById('dietaCustomInput');
        if (customInput) {
            customInput.style.display = 'inline-block';
            customInput.value = customMonthly;
        }
        if (typeof setDieta === 'function') {
            setDieta(customMonthly);
        }
    }
    if (typeof showToast === 'function') {
        showToast(`Zastosowano kwotę diety ${customMonthly} PLN/mc z Twojego paragonu!`, "success");
    }
};

})(typeof window !== 'undefined' ? window : this);
