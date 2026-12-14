# Uživatelský manuál Tigement (CZ)

Vítejte v Tigementu – pracovním prostoru pro plánování času a úkolů. Tento manuál provede základními pojmy a každodenním používáním.

## Obsah
- [Účel & filozofie plánování](#ucel)
- [Úvod & Pojmy](#pojmy)
- [Začínáme](#zaciname)
- [Práce ve Workspace](#workspace)
- [Prostory (Spaces)](#prostory)
- [Plánovací workflow (Den)](#workflow)
- [Termíny (tabulky LIST)](#terminy)
- [Automatické plánování & výpočty](#automat)
- [Mobilní UX](#mobilni-ux)
- [Skupiny úkolů](#skupiny)
- [Poznámkové bloky (Notebooks)](#notebooky)
- [Deník](#denik)
- [Statistiky](#statistiky)
- [Export (CSV / Markdown Review)](#export)
- [Platby & Premium](#platby)
- [Sdílení tabulek](#sdileni)
- [iCal odběr](#ical)
- [Časovač na displeji](#timer-display)
- [OAuth & přihlášení](#oauth)
- [Zapomenuté heslo](#zapomenute-heslo)
- [Archivace tabulek](#archivace)
- [Nastavení & Profil](#nastaveni)
- [Zálohování & Obnova dat](#zaloha)
- [AI asistent](#ai-asistent)
- [API tokeny](#api-tokeny)
- [Úvodní průvodce & Tutoriál](#uvodni-pruvodce)
- [Zkratky & Tipy](#zkratky)

<a id="ucel"></a>
## Účel & filozofie plánování
Tigement je optimalizovaný pro plán reálného dne. Zadáváte úkoly s délkami a aplikace je rozloží na časovou osu. Místo mikromanagementu začátků se soustředíte na pořadí a délku. Tigement pak automaticky spočítá začátky/konce, udržuje součet a umožňuje rychlé iterace.

<a id="pojmy"></a>
## Úvod & Pojmy
- Tabulky: dva typy – Den (plán s datem) a LIST (backlog). Každá tabulka obsahuje úkoly.
- Úkoly: název, volitelný začátek/konec (u Den), délka, výběr, skupina a poznámky (notebook).
- **End-to-End šifrování**: Veškerá data workspace jsou zašifrována na vašem zařízení před synchronizací. Pouze vy je můžete dešifrovat pomocí hesla. Dokonce ani vlastník serveru nemůže vidět vaše úkoly, poznámky nebo jakýkoliv obsah workspace.
- Sync: prémioví uživatelé mohou synchronizovat šifrovaný workspace mezi zařízeními.

<a id="zaciname"></a>
## Začínáme
Plánovací workspace vyžaduje registraci. Úvodní video a interaktivní tutoriál můžete vyzkoušet bez účtu; na konci se zaregistrujte nebo přihlaste.
1. Zaregistrujte se a přihlaste (e-mail/heslo nebo OAuth: Google, GitHub, Apple, Microsoft, X, Facebook).
2. Přidejte tabulku Den nebo LIST v pravém postranním panelu.
3. Přidejte úkoly; u Den se časy řetězí od počátečního času tabulky.
4. Na mobilu otevřete menu workspace přes **More** (⋯).

<a id="workspace"></a>
## Práce ve Workspace
- Řazení úkolů:
  - Desktop: tažením kdekoliv v řádku.
  - Mobil: tažením přes ikony ▲/▼ (během přesunu je scroll uzamčen).
- Výběr úkolů checkboxem; hromadné akce – přidat do skupiny nebo smazat.
- Na mobilu je stránkování fixně dole s tlačítky a rozbalovacím seznamem.
- Umístění kurzoru v názvu úkolu odpovídá přesnému kliknutí.
- **Režimy zobrazení**: Vše v jednom (volný canvas) nebo Prostory (dny vlevo, LIST prostory vpravo). Přepínač v postranním panelu.
  - Naposledy zvolený režim (Vše v jednom nebo Prostory) se na tomto zařízení pamatuje a obnoví se po reloadu stránky.
- **Zoom**: Pouze desktop – 50 % až 200 %. Rozdělené zobrazení v Prostorech: tažitelný oddělovač mezi dny a LIST panely.

<a id="prostory"></a>
## Prostory (Spaces)
- Organizujte LIST tabulky podle projektu, kontextu nebo kategorie. Každý prostor má název, ikonu a barvu.
- V režimu Prostory: dny jsou vlevo, LIST prostory vpravo. Přiřaďte každou LIST tabulku prostoru nebo „Všechny prostory“.
- Filtrujte workspace podle prostoru v režimu Vše v jednom. Pozice oddělovače (šířka levého/pravého panelu) se ukládá v nastavení.

<a id="workflow"></a>
## Plánovací workflow (Den)
1. Vytvořte tabulku Den – má datum a čas začátku prvního úkolu.
2. Přidejte úkoly v pořadí, v jakém je chcete dělat.
3. Nastavte realistickou délku (např. 00:30, 01:15). Použijte předvolby délky pro rychlý výběr (kliknutí na předvolbu nastaví délku okamžitě).
4. Tigement vypočítá začátky/konce řetězením délek od času začátku tabulky.
5. Změna pořadí okamžitě přepočítá celý den.
6. V hlavičce sledujte součet času (např. 8h).

Tip: Potřebujete pevný začátek? Nastavte čas začátku tabulky; ostatní se dopočítá podle délek.

<a id="terminy"></a>
## Termíny (tabulky LIST)
- Každý úkol v tabulce LIST může mít volitelný termín: datum a případně čas. Obojí je na začátku prázdné.
- Datum lze zadat bez času. Čas lze zadat jen po zadání data. Obojí smažete tlačítkem ×.
- Řádek zežloutne, když do termínu zbývá nejvýše 24 hodin, a zčervená, když termín už uplynul. Termín pouze s datem platí celý tento kalendářní den a je po termínu až následující den.
- Termín je nejzazší čas, do kdy má být úkol hotový. Nemění délku úkolu ani denní rozvrh. Úkoly bez termínu vypadají a chovají se jako dřív.
- Tabulky Den sloupec termínu neukazují. Při přesunu úkolu termín na úkolu zůstane.

<a id="automat"></a>
## Automatické plánování & výpočty
- Řetězení časů: konec úkolu N je začátek úkolu N+1.
- Změna délky aktualizuje všechny následující časy.
- Celkový součet: v hlavičce tabulek Den a LIST („Time sum“).
- Vizuální nápověda:
  - Začíná-li název úkolu časem (např. „09:30 Stand‑up“), aplikace ukáže shodu/neshodu s vypočteným začátkem.
  - Neshody zvýrazní, abyste snadno sladili očekávání s plánem.
- Mobilní bezpečnost: přesun jen přes ▲/▼, během přesunu je scroll zablokován.
- Automatické dokončování názvu úkolu: při psaní názvu prohlížeč nabízí existující názvy úkolů z vašeho workspace.

<a id="mobilni-ux"></a>
## Mobilní UX
- Přesun je omezen na ▲/▼; dlouhé podržení názvu otevře „Přesun do tabulky“.
- Haptická odezva při otevření nabídky přesunu.
- Zámek scrollu během přesunu proti nechtěnému posunu stránky.

<a id="skupiny"></a>
## Skupiny úkolů
- Každý úkol může mít skupinu s ikonou a barvou.
- Kliknutí na ikonu (nebo tečku) otevře výběr; lze vytvářet vlastní skupiny.
- Pozadí názvu úkolu odpovídá barvě skupiny (text s automatickým kontrastem).
- Hromadné akce → Přidat vybrané do skupiny.

<a id="notebooky"></a>
## Notebooks
- Notebook workspace: obecné poznámky.
- Notebook úkolu: poznámky k úkolu (ikona knihy u úkolu).
- Podpora Markdownu (nadpisy, seznamy, tabulky, kód se zvýrazněním).
- Notebooky jsou pohyblivá okna, která lze přemísťovat.

<a id="denik"></a>
## Deník
- Denní deník s datovanými záznamy. Plná podpora Markdownu.
- Vytvářejte záznamy ze seznamu Deník; kliknutím otevřete. Režim úprav/náhled. Export jednotlivých záznamů do Markdownu.
- Tažitelné okno deníku na desktopu.

<a id="statistiky"></a>
## Statistiky
- Přehled: celkem tabulky, úkoly (aktivní/archivované), délka, archivované tabulky.
- Skupiny úkolů: počet, úkoly podle skupiny, délka podle skupiny.
- Úložiště: prohlížeč (localStorage) a server (prémiové).
- Export filtrovaných dat: filtr podle skupiny úkolů a rozsahu dat (vše, posledních 7/30 dní, tento měsíc, vlastní).

<a id="export"></a>
## Export
- CSV Export/Import v postranním panelu.
- Markdown „Export Review“ u každé tabulky – vygeneruje `YYMMDD-nazev.md` se seznamem úkolů, časy, termínem (pokud je nastaven) a součtem.

<a id="platby"></a>
## Platby & Premium
- BTCPay pokladna s kupóny. Více platebních metod: BTCPay, Stripe, PayPal (pokud povoleno).
- Referenční kupóny: prémioví uživatelé získávají kupóny při nákupu; sdílejte nebo použijte pro bezplatný prémiový čas.
- Aktivace předplatného přes webhooky; idempotentní zpracování.
- Při použití Cloudflare nastavte odpovídající povolovací pravidla.

<a id="sdileni"></a>
## Sdílení tabulek (Premium)
- E2EE sdílení tabulek e-mailem. Příjemci dostanou oprávnění Prohlížet nebo Upravovat.
- Tlačítko Sdílet v hlavičce tabulky. Příjemci najdou tabulky v **More → Tabulky → Sdíleno se mnou**.
- Příjemci bez premium mohou prohlížet sdílené tabulky a stahovat aktualizace; k úpravám je potřeba premium.
- Pouze prohlížení: otevřít tabulku, bez úprav. Úpravy: živá editace v SharedTableEditorModal nebo přidat do workspace a odeslat změny.
- Stáhnout změny: majitel i příjemce mohou stáhnout aktualizace. Řešení konfliktů při editaci více příjemci.

<a id="ical"></a>
## iCal odběr (Premium)
- URL živého kalendářového kanálu pro Google Calendar, Apple Calendar, Outlook.
- Profil → Aplikace & kalendář → povolit iCal odběr. Použijte **Odběr na jedno kliknutí**: Přidat do Google Calendar, Odběr (Apple / Outlook desktop) nebo Přidat do Outlook (web). URL lze také zkopírovat a vložit do libovolné kalendářové aplikace.
- Soukromí: data se ukládají na serveru nešifrovaná kvůli kanálu. Pouze po volbě.

<a id="timer-display"></a>
## Časovač na displeji (Premium)
- Na druhém zařízení otevřete `/timer-display`. Zobrazí se osmimístný kód. Profil ukáže adresu, kterou na displeji otevřete. Kód tam zadejte, nebo místo toho ukažte QR kód. Odkaz v QR je na jedno použití. Kopírování nechá tajemství v historii schránky, dokud se odkaz nepoužije nebo nevyprší. U každého připojeného displeje zůstane jméno, které jste zadali, a v seznamu ho můžete přejmenovat.
- Na obou obrazovkách je ověřovací kód. Potvrďte jen když se shodují. Můžete spárovat až 10 displejů a každý odvolat.
- Klepnutím na Exit nahoře na obrazovce opustíte celou obrazovku. Klepnutí na název úkolu otevře jeho poznámku jako formátovaný markdown. Displej má vlastní zvuk, hlasitost, světlý nebo tmavý vzhled a záblesk, který při konci úkolu třikrát převrátí barvy. V nastavení je i počet následujících úkolů s časy. Výchozí jsou 2. Když prohlížeč zvuk blokuje, displej to řekne a klepnutí ho zapne. Vypnutý zvuk tu hlášku skryje.
- „Can't reach Tigement“ znamená, že displej je offline. „Connected. The latest schedule has not been published yet.“ znamená, že spojení funguje a přihlášené zařízení nebo planner ještě nepublikoval aktuální rozvrh.
- Když dva dny není žádný publisher online, displej oznámí konec okna rozvrhu, včetně tabulek bez data. Pokračuje, až je online přihlášené zařízení nebo planner.
- Odvolání zastaví nové rozvrhy. Displej, který je zrovna offline, ukazuje poslední stažený rozvrh, dokud se znovu nepřipojí. Odvolání nesmaže data, která už na zařízení jsou.

<a id="oauth"></a>
## OAuth & přihlášení
- Přihlášení přes Google, GitHub, Apple, Microsoft, X nebo Facebook (pokud povoleno vaší instancí).
- Uživatelé OAuth (Google, GitHub, Microsoft): můžete **použít bezpečný klíč uložený u poskytovatele** (nemusíte si pamatovat heslo; poskytovatel by mohl klíč přečíst; data v Tigement zůstávají soukromá) nebo **použít vlastní heslo**. U Apple a dalších platí pouze heslo.
- Uživatelé OAuth, kteří zvolí vlastní heslo: nastavte ho při prvním přihlášení a zapamatujte si ho – odemyká vaše data.
- „Důvěřovat zařízení 30 dní“ přeskočí 2FA pro tuto relaci.

<a id="zapomenute-heslo"></a>
## Zapomenuté heslo
- V přihlašovacím okně klikněte na „Zapomenuté heslo?“, v e-mailu otevřete odkaz a nastavte nové heslo.

// ... Previous content remains unchanged

<a id="archivace"></a>
## Archivace tabulek
- V menu tabulky (⋮) zvolte Archivovat.
- Tabulku můžete také archivovat kliknutím na ovládací prvek Smazat (×) v hlavičce tabulky a v zobrazeném modálu zvolit **Archivovat tabulku** místo trvalého smazání.
- Archivované tabulky zmizí z workspace, ale zůstanou uložené v nabídce Archiv (postranní panel).
- Obnovení z nabídky Archiv (zobrazuje datum/název a počet úkolů).

// ... Following content remains unchanged

<a id="nastaveni"></a>
## Nastavení & Profil
- Tlačítko profilu otevře Profil & Bezpečnost (2FA, iCal, Pokročilé šifrování).
- **End-to-End šifrování**: Data workspace jsou zašifrována klíčem odvozeným z vašeho hesla ještě před opuštěním vašeho zařízení. To znamená:
  - Vaše data jsou na serveru nečitelná – dokonce ani administrátor serveru nemá přístup k vašim úkolům, poznámkám nebo jakémukoliv obsahu workspace
  - Pouze vy můžete dešifrovat svá data pomocí hesla
  - Pokud zapomenete heslo, vaše zašifrovaná data nelze obnovit (používejte správce hesel)
  - V pokročilých nastaveních můžete nastavit vlastní šifrovací klíč pro dodatečnou bezpečnost
- Nastavení obsahuje preference workspace (téma, formáty času/data, časovače, volba timepickerů).
- **Podmíněné výchozí úkoly** (Premium): Přidejte pravidla v Nastavení pro automatické vytváření úkolů při přidávání nových tabulek. Např. „Při vytvoření nové denní tabulky v pondělí přidej úkol ‚8:00 Review‘ s délkou 30 minut.“ U každého úkolu můžete nastavit skupinu, poznámku a předvybrání. V editoru pravidla můžete šablonové úkoly přeuspořádat tažením nebo tlačítky ▲/▼ (pořadí určuje, jak se objeví v nových tabulkách), a skupinu vybrat stejným vizuálním výběrem jako v denní tabulce. Pravidla mohou používat den v týdnu, den v měsíci, měsíc nebo vlastní výrazy. Při přidání podmínky typu výraz rozbalte „Reference výrazů“ pro proměnné, operátory a klikatelné příklady. Nastavení v Nastavení → Podmíněné výchozí úkoly.
- **Časovač**: Odpočet pro aktuální úkol. Vaše volba zobrazit nebo skrýt časovač se pamatuje po obnovení stránky, stejně jako přepínače zvukové a vizuální notifikace v panelu časovače. Na mobilu tlačítko Časovač na spodní liště přepíná panel časovače zapnutý/vypnutý.
- **Předvolby délky**: Nastavte rychlé tlačítka ve výběru délky. Zadejte minuty oddělené čárkou (např. "15, 30, 60, 120"). Kliknutí na předvolbu nastaví délku okamžitě bez nutnosti stisknout "Hotovo".
- **Chování relace a dat v prohlížeči**:
  - **Anonymní (bez účtu)** – Data vytvořená v tomto prohlížeči zůstávají lokálně, dokud je sami nesmažete (žádná přihlašovací relace, žádné automatické mazání).
  - **Přihlášený (free / ne‑premium)** – Když vyprší relace nebo se odhlásíte, Tigement vymaže přihlašovací tokeny a šifrovací/sdílecí klíče a zastaví synchronizaci, ale ponechá vaše zašifrovaná/lokální data (tabulky, notebooky, deník, archivy, historie/nastavení AI) v prohlížeči pro offline použití. Workspace bude na tomto zařízení vypadat prázdný/uzamčený, dokud se znovu nepřihlásíte.
  - **Přihlášený (premium)** – Když vyprší relace nebo se odhlásíte, Tigement vymaže přihlašovací tokeny, šifrovací/sdílecí klíče **a** data workspace uložená v prohlížeči (tabulky, notebooky, deník, archivy, připnuté položky, historie/nastavení AI atd.) z daného zařízení. Data zůstávají bezpečně uložena na serveru a znovu se stáhnou po dalším přihlášení. Pokud zůstanete offline tak dlouho, že relace vyprší, mohou se neuložené lokální změny na tomto zařízení po opětovném připojení ztratit, pokud si předem nestáhnete JSON zálohu (Profil → Zálohování dat → Stáhnout zálohu).

<a id="zaloha"></a>
## Zálohování & Obnova dat

### Zálohování dat
- V menu Profil → sekce Bezpečnost → **Zálohování dat**, klikněte na "Stáhnout zálohu"
- Exportuje všechna vaše data (tabulky, nastavení, skupiny úkolů, poznámkové bloky, archivované tabulky) jako čitelný JSON soubor
- Formát názvu souboru: `tigement-backup-YYYY-MM-DD-HHMMSS.json`
- Dostupné všem uživatelům (zdarma i premium)
- **Důležité**: Pravidelně zálohujte svá data, zejména pokud používáte vlastní šifrovací klíč

### Ochrana před selháním dešifrování
Pokud váš šifrovací klíč neodpovídá datům na serveru (např. po změně hesla nebo nastavení vlastního klíče na jiném zařízení), Tigement:

1. **Blokuje synchronizační operace**, aby zabránil ztrátě dat
2. **Automaticky otevře menu Profil** s varovným bannerem
3. **Nabídne dvě možnosti obnovy**:
   - **Zadat vlastní klíč**: Pokud používáte vlastní šifrovací klíč, zadejte ho pro obnovení přístupu. Aplikace automaticky zopakuje synchronizaci.
   - **Vynutit přepsání**: ⚠️ **Varování**: Toto trvale smaže všechna zašifrovaná data na serveru. Použijte to pouze pokud si jste jisti, že chcete přepsat data na serveru aktuálními lokálními daty.

**Proč k tomu dochází:**
- Pokud resetujete heslo účtu přes "Zapomenuté heslo", nové heslo se stane šifrovacím klíčem
- Pokud jste předtím měli vlastní šifrovací klíč, nové heslo neodšifruje stará data
- Vždy znovu nastavte svůj vlastní šifrovací klíč po resetu hesla, nebo použijte stejné heslo, které bylo použito při šifrování dat

**Doporučené postupy:**
- Používejte správce hesel pro zapamatování šifrovacího hesla
- Nastavte vlastní šifrovací klíč a používejte ho konzistentně na všech zařízeních
- Pravidelně stahujte zálohy, abyste měli lokální kopii svých dat
- Pokud resetujete heslo, okamžitě znovu nastavte svůj vlastní šifrovací klíč (pokud jste ho používali)

<a id="ai-asistent"></a>
## AI asistent
- Přineste si vlastní AI (BYOA): připojte OpenAI, Anthropic nebo vlastní (Ollama, LM Studio). Vaše API klíče, vaše soukromí.
- Profil → AI asistent: nastavení poskytovatele, API klíče, modelu, režimu (Náhled/Automatický).
- Menu Workspace → AI asistent: zadejte požadavky (např. „Přesuň pondělní úkoly na úterý“). Režim náhledu: prohlédněte změny před použitím. Časové okno pro vrácení: revertujte AI akce v konfigurovatelném čase.
- Historie AI: zobrazení minulých AI akcí a vrácení nedávných změn.

<a id="api-tokeny"></a>
## API tokeny
- Profil → Vývojář & pokročilé → API tokeny. Generujte tokeny pro CLI a integrace.
- Rozsahy: workspace:read, workspace:write. Volitelně: povolit dešifrování pro CLI.
- Formát tokenu: `tig.PREFIX.TEK`. Uložte ihned – tokeny nelze znovu načíst.

<a id="uvodni-pruvodce"></a>
## Úvodní průvodce & Tutoriál
- Uvítací modál a interaktivní tutoriál při prvním spuštění. Zobrazí se automaticky (pokud není zakázáno).
- Nápověda → Tutoriál / Úvodní průvodce pro znovuotevření. Tutoriál běží v sandboxu – nemění uživatelská data.
- Kroky: čas začátku dne, názvy úkolů, délky, řazení, přesouvání úkolů mezi tabulkami.
- Nápověda → Resetovat úvodní průvodce / Znovu povolit úvodní průvodce pro reset příznaků.

<a id="zkratky"></a>
## Zkratky & Tipy
- Undo / Redo v postranním panelu.
- Přepínání mezi přímou editací času a volbou přes timepicker.
- Hromadné zatržení: „Select All“ checkbox v hlavičce.

---
Tento manuál je verzovaný v repozitáři. Nejnovější online verzi otevřete přes „User Manual“ v menu aplikace.

