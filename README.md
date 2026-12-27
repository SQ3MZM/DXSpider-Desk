# DXSpider Desk

Program dla sysopów DX clusterów na DXSpiderze. [English below](#english)

Dodaje użytkowników i nody, pokazuje mapę połączeń, szuka przyczyn zerwanych linków, zmienia filtry i blokady, robi kopie ustawień. Działa na Twoim komputerze i łączy się z serwerem przez SSH. Na serwerze nic nie trzeba instalować.

Program jest nieoficjalny: nie tworzą go ani nie sprawdzają autorzy DXSpidera. Do wersji 1.0.0 nazywał się Cluster Agent.

## Czego potrzeba

- 64-bitowy Windows 10 albo 11, przeglądarka nie jest potrzebna
- serwer z DXSpiderem 1.57 (mojo), do którego logujesz się przez SSH na dowolnym porcie, hasłem albo kluczem

## Uruchomienie

1. Uruchom instalator `DXSpider Desk <wersja>.exe`. Nie potrzebuje praw administratora.
2. Windows może ostrzec, że nie zna wydawcy, bo instalator nie ma płatnego podpisu. Wybierz „Więcej informacji”, a potem „Uruchom mimo to”, ale tylko gdy plik pochodzi ze strony tego projektu albo wprost od autora.
3. Kliknij ikonę na pulpicie. Dalej prowadzi **Pomoc** w górnym pasku.

Nowszą wersję instaluje się tak samo, na starą. Dane zostają. Odinstalujesz program w Ustawieniach Windows.

## Dla osoby, która buduje program

Potrzebny jest Node.js 24 i raz `npm install`. `start.cmd` otwiera program w przeglądarce, a własne okno ma wersja z instalatora. Testy: `npm test`. Instalator buduje polecenie `powershell -ExecutionPolicy Bypass -File windows\zbuduj.ps1`, gotowy plik jest w katalogu `wynik`. Przed budowaniem podnieś numer w `package.json`.

## Bezpieczeństwo

- Strona jest dostępna tylko z tego komputera.
- Hasło do serwera ani hasło klucza nie są nigdzie zapisywane.
- Przed zmianą w użytkownikach i nodach program pyta i robi kopię.
- Program pobiera z internetu publiczny katalog dxcluster.info, gdy sprawdzasz node. Danych o Tobie nie wysyła.

## English

A program for sysops of DX clusters running DXSpider. It adds users and nodes, shows a connection map, looks for causes of lost links, changes filters and blocks, and backs up the settings. It runs on your computer and connects to the server over SSH. Nothing has to be installed on the server.

This is an unofficial program, not made or reviewed by the DXSpider authors. Up to version 1.0.0 it was called Cluster Agent.

You need 64-bit Windows 10 or 11 (no browser needed) and a server with DXSpider 1.57 (mojo) that you reach over SSH on any port, with a password or a key.

1. Run the installer `DXSpider Desk <version>.exe`. It needs no administrator rights.
2. Windows may warn about an unknown publisher, because the installer has no paid signature. Choose “More info”, then “Run anyway”, but only if the file comes from this project's page or directly from the author.
3. Click the icon on the desktop. The language button and **Help** are in the top bar.

Install a newer version over the old one. Your data stays. You can uninstall the program in Windows Settings.

### Building

You need Node.js 24 and one `npm install`. `start.cmd` opens the program in a browser; the installed version has its own window. Tests: `npm test` (they need `sh`, for example from Git for Windows, or some are skipped). Build the installer with `powershell -ExecutionPolicy Bypass -File windows\zbuduj.ps1`; the finished file is in the `wynik` folder. Raise the version in `package.json` first. Comments in the code are in Polish.

### Security

The page is available only from this computer. The server password and key passphrase are never saved. The program asks and makes a backup before changing users and nodes. From the internet it fetches the public dxcluster.info directory when you check a node. It sends no data about you.

## Licencja / License

[MIT](LICENSE)
