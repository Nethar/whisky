# Whisky fórum 2011–2026 · vzpomínkový archiv

Statický web s archivem veřejné části fóra **whisky.nethar.cz** (únor 2011 – leden 2026):
databáze lahví a recenzí, archiv vláken, profily členů, animované statistiky a pár hrátek.

Běží na GitHub Pages bez jakéhokoli buildu: `index.html` + `assets/` + `data/`.

## Co tu je a co ne

- Jen fóra, která mohl číst nepřihlášený návštěvník. Skrytá fóra (Bratrstvo rašeliny, Hradecké degustace,
  Marpek, Poshík, Petr 70) nejsou exportována vůbec.
- Jen přezdívky. Žádné e-maily (ani ty napsané v příspěvcích), IP adresy, hesla, soukromé zprávy ani profilové údaje.
- Přílohy nahrané přímo na fórum se nedochovaly, zobrazuje se jen jejich název.

## Data

`data/*.json` vyrábí `tools/export.py` z SQL dumpu phpBB (dump sám v repu není):

```sh
mysql -e "CREATE DATABASE phpbb_local CHARACTER SET utf8mb4"
mysql phpbb_local < forum.sql
pip install pymysql
python3 tools/export.py --db phpbb_local --user root --out data
```

| soubor | obsah |
|---|---|
| `forums.json` | veřejná fóra a jejich hierarchie |
| `topics.json` | vlákna (u značek a destilátů = lahve) |
| `reviews.json` | všechny recenze z tagu `[recenze]` s metadaty (alkohol, barva, body, WhiskyBase ID, chuťové skupiny) |
| `users.json` | přezdívky a souhrnné statistiky |
| `stats.json` | měsíční a hodinové agregace pro grafy |
| `t/<id>.json` | příspěvky vlákna jako bezpečné HTML |

### Formát recenzí

Recenze se psaly mezi `[recenze]` a `[/recenze]` (volitelně `[recenze=Název]`) s položkami
`aroma`, `chut`, `dozvuk`, `shrnuti` (volitelně s body, např. `[aroma=25]`), `body`, `barva` (−3 až +3),
`alkohol`, `wb` (ID na WhiskyBase), `wol` (WhiskyOnline), `www` a `vlastni=Název`.
Body si každý dával na jiné škále, proto je web nesčítá napříč lidmi.

## Lokálně

```sh
python3 -m http.server
# http://localhost:8000
```

Po změně `assets/` zvyšte `?v=` u odkazů v `index.html`, ať prohlížeče nevezmou starou verzi z mezipaměti
(GitHub Pages ji drží až 10 minut).

## Soukromé akce
`#/akce` (odkaz v patičce) obsahuje předělané samostatné weby Hradeckých degustací a Bratrstva rašeliny.
Data: `python3 tools/private_events.py <hkdegu> <bratrstvo/web/bratrstvo> data/akce.json`, obrázky v `img/akce/`.
Ze skrytých fór se nic nepřebírá, jen obsah obou dříve veřejných webů.
