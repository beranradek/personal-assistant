# E-mail jako komunikační kanál osobního asistenta

Stav: návrh k implementaci, 22. 11. 2026. Cíl je vlastní TypeScriptový adaptér pro stávající
gateway. Tento dokument neopravňuje ke zřízení schránky ani k odeslání testovacích e-mailů.

## Uživatelská zkušenost a rozsah

Radek napíše ze schválené adresy na samostatnou adresu asistenta. Asistent zpracuje text jako
uživatelský požadavek a odešle jednu finální odpověď ve stejném e-mailovém vlákně. Telegram a další
kanály zůstávají funkční; kontext asistenta je podle současného nastavení sdílený napříč kanály.
Předpoklad MVP: jedna schránka a jedna nebo více explicitně povolených adres stejného vlastníka.
Bezpečnostní akce, oprávnění nástrojů a pravidla pro zásahy do externích služeb zůstávají stejná
jako u Telegramu. SMTP odpověď odesílat pouze na ověřenou schválenou adresu odesílatele.

MVP: textové zprávy v UTF-8, IMAP polling, SMTP, správná vlákna, trvalý stav doručování, ověření
odesílatele, soukromí a provozní diagnostika. Přílohy jsou ve výchozím stavu odmítnuté; podpora
vstupních a výstupních příloh je samostatná následující etapa. E-mail není přístup do Radkovy osobní
schránky ani automatické odpovídání jejím kontaktům. Proaktivní e-mailové heartbeat/cron notifikace
nejsou v MVP zahrnuty, aby se beze změny zachovalo stávající směrování.

## Co jsme ověřili u Hermesu

- [Dokumentace e-mailového gatewaye](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/messaging/email.md)
  doporučuje oddělenou schránku, přímý IMAP/SMTP, polling po 15 s, povolené odesílatele a odpovědi
  ve vlákně. Je to něco jiného než jeho samostatný skill pro správu e-mailové schránky.
- [Adaptér](https://github.com/NousResearch/hermes-agent/blob/main/plugins/platforms/email/adapter.py)
  před načtením těla nejprve kontroluje omezené hlavičky, přesnou povolenou adresu a důvěryhodný
  `Authentication-Results`; automatické zprávy ignoruje. Podporuje MIME přílohy a SMTP odpovědi.
- Při prvním připojení označuje stávající zprávy jako přečtené a používá `UNSEEN`; při načítání
  přijaté zprávy ji označuje za přečtenou před předáním agentovi. Po pádu mezi těmito kroky tak
  může dojít ke ztrátě zpracování. V našem řešení tento postup nepřebírat.
- Stav jeho vláken je v adaptéru mapovaný podle adresy; naše návrhová jednotka je konkrétní přijatá
  zpráva, protože souběžné konverzace jednoho odesílatele nesmějí dostat odpověď do jiného vlákna.
- Hermes používá Pythoní knihovny; naše implementace nepřebírá jeho kód a bude používat ověřené
  TypeScript/Node knihovny s verzemi a licencemi ověřenými při implementaci.

## Výchozí stav v personal-assistant

- `src/core/types.ts`: `Adapter` (`start`, `stop`, `sendResponse`) a `AdapterMessage` se `source`,
  `sourceId`, `text` a `metadata`; `AdaptersConfigSchema` zatím zná Telegram, Slack a GitHub webhook.
- `src/daemon.ts`: sestaví adaptér, registruje ho do `src/gateway/router.ts` a předává přijaté zprávy
  přes `queue.enqueue`. Fronta v `src/gateway/queue.ts` je paměťová, omezená velikostí a vrací
  `accepted`/`reason`; při zaplnění či restartu nelze její přijetí považovat za trvalé uložení.
- Odpověď je směrovaná podle `source` a zachovává `metadata`. `src/session/unified.ts` v současnosti
  vrací společný klíč `user--default`; `sourceId` tedy sám nevytváří samostatnou konverzaci.
- `integ-api` již umí přístup ke Gmailu pro uživatelské dotazy přes lokální proxy, nikoli tento
  obousměrný gateway. Nevyužívat jeho read-only integraci jako údajně hotový e-mailový kanál.

## Architektura a konkrétní změny

1. `src/adapters/email.ts`: implementovat existující kontrakt `Adapter`, životní cyklus, IMAP a SMTP
   transporty za injektovanými rozhraními pro testy. V `src/daemon.ts` adaptér zaregistrovat jen při
   explicitním zapnutí a korektně ukončit polling i spojení. Handler předává pouze autorizovanou zprávu.
2. `src/core/types.ts`, `src/core/config.ts`, konfigurační šablony a `docs/settings/`: přidat zpětně
   kompatibilní default `adapters.email.enabled=false`, přesné adresy, mailbox, interval, limity,
   TLS a identifikaci důvěryhodného `authserv-id`. Hesla/tokeny nesmějí být v repozitáři, workspace,
   transkriptech ani logu. Před implementací zvolit způsob secrets odpovídající existující správě PA;
   neověřeně netvrdit, že již existuje univerzální vault. Pouze explicitně zadaný secret reference
   nebo zabezpečený konfigurační soubor s omezenými právy mimo workspace; bez hodnot v diagnostice.
   OAuth2 pro zvoleného poskytovatele navrhnout podle skutečných možností; IMAP/SMTP s app heslem je
   samostatná podporovaná varianta, dostupnost obou metod se u poskytovatelů liší.
3. `src/adapters/email-*`: izolovat MIME parser, autentizaci, identitu vláken a trvalé úložiště od
   transportu. Volbu knihoven IMAP, SMTP a MIME doložit údržbou, licencí a bezpečností; TLS s validací
   certifikátu je povinné, žádný tichý downgrade. Na VPS použít jeden omezený poller, timeouty,
   obnovu spojení s backoffem a nejvýš jednu instanci pracující se schránkou.
4. `AdapterMessage.metadata` přenese interní neprůhledný identifikátor vstupního záznamu. Bezpečně
   uložený záznam uchová normalizovaný schválený `From`, původní `Message-ID`, `References`, předmět,
   adresu schránky a interní ID vlákna. `Reply-To` ani obsah zprávy nesmějí změnit příjemce. Hlavičky
   musí projít validací proti CR/LF injection. Při odesílání použít `In-Reply-To` pro konkrétní
   příchozí `Message-ID`, omezené `References`, `Re:` bez řetězení a nový stabilní `Message-ID`.
   Nesmí existovat jedna měnitelná globální položka kontextu na odesílatele.
5. Zachovat sjednocenou session jako výchozí vlastnost PA. Poštovní vlákno je nejprve doručovací
   identita, nikoli automaticky izolovaný kontext modelu. Změnu na kontext po vláknech řešit později
   samostatným nastavením a migrací; neslibovat izolaci, kterou gateway dnes neposkytuje.

## Spolehlivé zpracování a restart

IMAP zprávu identifikovat `(account, mailbox, UIDVALIDITY, UID)`, nikoli samotným UID nebo `UNSEEN`.
Načítat přes `BODY.PEEK`, stav v samostatné lokální SQLite databázi mimo verzovaný workspace, se
zamčeným souborem a úzkými právy. První aktivace pořídí bezpečný watermark bez hromadného označování
starých zpráv jako přečtených; zpracování existující pošty musí být samostatná vědomá volba.
Při změně UIDVALIDITY zastavit automatické přehrání, upozornit a vyřešit nové počáteční hranice.

Přijetí uložit transakčně jako `received`, pokračovat přes `queued`, `processing`, `response_ready`,
`sending`, `sent`; provést recovery po restartu a omezené opakování s backoffem. Fronta nyní nemá
trvalý ack ani životní cyklus jednotlivé úlohy, proto je nutné rozšířit gateway o explicitní callbacky
nebo adapter-specific durable dispatch: pouhý návrat `enqueue(accepted)` není důkaz dokončení.
Při plné frontě ponechat záznam ve stavu pro opakování a neposílat opakované busy maily. Až po
trvalém převzetí lze případně nastavit IMAP příznak, který ale není zdrojem pravdy. Deduplikovat
opakované načtení i konkurenční polling a testovat všechny hranice pádu.

SMTP nemá obecnou transakční záruku přesně jednoho odeslání. Přerušení po přijetí serverem může mít
nejistý výsledek. U `sending` s nejasným výsledkem **neslibovat exactly-once** a bezhlavě neopakovat:
zachovat stabilní Message-ID, označit stav `delivery_unknown`, upozornit a umožnit kontrolu ve
schránce / ruční nebo explicitně nakonfigurované opakování. Oddělit selhání před SMTP přijetím od
nejistého dokončení. Automaticky neopakovat agentovu externí akci jen proto, že selhal e-mail.

## Bezpečnost a soukromí

- Standardně explicitní úplné povolené adresy a fail-closed ověření autentizace domény `From`:
  posuzovat jen horní `Authentication-Results` od přesně nakonfigurovaného důvěryhodného přijímacího
  serveru, který odstraňuje podvržené hlavičky svého authserv-id. Vyžadovat DMARC pass nebo správně
  alignované SPF/DKIM dle ověřených pravidel poskytovatele. Pokud server tento důkaz neposkytuje,
  automatický kanál nespouštět; samotný `From`, hlavičky dodané odesílatelem ani předmět nestačí.
  Ověření domény nedokazuje identitu konkrétního uživatele při kompromitaci jeho účtu.
- Neodesílat odpověď na neautorizované zprávy; ignorovat vlastní zprávy, mailing listy, bounce a
  `Auto-Submitted`, použít odchozí `Auto-Submitted: auto-replied` a ochranu proti smyčkám a limitům.
  Žádný automatický pairing, žádné automatické schvalování akcí na základě citovaného e-mailu.
- Limity pro počet a velikost hlaviček a zpráv, MIME a dekódování; nepřistupovat ke vzdáleným
  obrázkům/URL z HTML, nevykonávat HTML. Preferovat `text/plain`, HTML převést bezpečně offline.
  Citace a přeposlaný obsah oddělit jako nedůvěryhodné podklady; nedovolit, aby přepsaly systémové
  instrukce. Prompt injection se nedá spolehlivě vyřešit pouhým textovým oddělovačem: rozhodnutí
  o právech musí zůstat mimo model, u nástrojů a schvalovacích pravidel.
- Obsah e-mailů a příloh nezapisovat do aplikačních logů, metrics ani verzované paměti. Auditovat jen
  náhodné interní ID, stav, časy a chybovou kategorii. Ověřit stávající denní logy, transkripty,
  redakci a zálohování: e-mailový obsah může skončit v unified session i daily logu. Stanovit
  explicitní nastavení uchování, oprávnění, mazání a informovat uživatele před aktivací.
- Přílohy až po odděleném bezpečnostním návrhu: limity, náhodné názvy, kontrola skutečného typu,
  žádná extrakce ZIP nebo spouštění, bezpečný inbox ve workspace a životní cyklus; při odesílání jen
  výslovně určené soubory z povolených cest, kontrola symlinků a soukromí. První verze je přeskočí
  a odesílatele o tom informuje v rámci ověřené odpovědi.

## Implementační etapy a akceptační testy

1. **Kontrakt a konfigurace:** schéma, migrace staré konfigurace, secrets redakce, fake IMAP/SMTP.
   Testovat default-off, odmítnutí neúplné/nebezpečné konfigurace a bezpečný start/stop.
2. **Příjem a autorizace:** více hlaviček `Authentication-Results`, podvržené či chybějící razítko,
   DMARC/SPF/DKIM alignment, více `From`, `Reply-To`, self/bounce/list, malformed MIME, limity,
   prázdná zpráva a HTML bez síťových požadavků. Nepovolený odesílatel nesmí spustit agenta ani
   dostat odpověď. Testovat včetně špatně nakonfigurovaného serveru.
3. **Trvalá fronta a výpadky:** deduplikace UID, restart při každém přechodu, plná fronta, více
   příchozích v jednom pollu, souběžný poll, změna UIDVALIDITY, výpadky IMAP/SMTP, nejasný SMTP
   výsledek. Ověřit, že retry nepovede k opětovnému provedení externího úkonu.
4. **Routing a vlákna:** fake gateway a transporty; dvě paralelní vlákna stejného odesílatele,
   souběh s Telegramem, metadata i po restartu, `References`/`In-Reply-To`, jednoznačný příjemce,
   nezměněná unified session, bez odchozích průběžných e-mailů, včetně prázdné odpovědi a chyby.
5. **Ověření a provoz:** cílené unit/integration testy, test lokálního IMAP/SMTP serveru bez pravých
   údajů a bezpečnostní review. Dokumentovat nastavení schránky, bezpečnou správu přístupu, logy,
   recovery a vypnutí. Živý test až po konfiguraci dedikovaného účtu Radkem; adresy ani přístupové
   údaje neposílat do chatu a žádnou zprávu neposílat bez příslušného oprávnění.
6. **Přílohy a proaktivní doručování** jsou následné samostatné změny s vlastním testováním a
   nastavením; jejich chování nesmí být v MVP naznačeno jako hotové.

## Rozhodnutí před živým nasazením

Poskytovatel samostatné schránky a podporovaný způsob přihlášení; adresy vlastníka pro allowlist;
hodnota důvěryhodného authserv-id a potvrzení, že server potlačuje podvržené hlavičky; politika
retence a zda později povolit přílohy či e-mailové notifikace. Tyto údaje nejsou nutné pro přípravu
implementace a lokálních testů.

## Zdroje

- [Hermes: e-mailový gateway](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/messaging/email.md)
- [Hermes: implementace e-mailového adaptéru](https://github.com/NousResearch/hermes-agent/blob/main/plugins/platforms/email/adapter.py)
- [RFC 9051: IMAP](https://datatracker.ietf.org/doc/html/rfc9051)
- [RFC 5322: formát zpráv a hlaviček](https://datatracker.ietf.org/doc/html/rfc5322)
