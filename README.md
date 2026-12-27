# DXSpider Desk

**[Polski](#polski)** · **[English](#english)**

## Polski

Program dla sysopów DX clusterów na DXSpiderze. Dodaje użytkowników i nody, pokazuje mapę połączeń, szuka przyczyn zerwanych linków, zmienia filtry i blokady, robi kopie ustawień. Działa na Twoim komputerze i łączy się z serwerem przez SSH. Na serwerze nic nie trzeba instalować.

Program jest nieoficjalny: nie tworzą go ani nie sprawdzają autorzy DXSpidera. Do wersji 1.0.0 nazywał się Cluster Agent.

### Jak to wygląda

Znaki, adresy i hasła na obrazkach są zmyślone.

**Mapa połączeń.** Widać, kto jest połączony, a kto nie. Kliknij node i wybierz, co z nim zrobić.

![Mapa połączeń noda z listą użytkowników](docs/mapa-pl.png)

**Nowy node.** Wypełniasz pola, a program układa komendy i skrypt połączenia. Możesz je skopiować albo kliknąć Wykonaj.

![Formularz nowego noda i gotowe komendy](docs/node-pl.png)

**Spoty na żywo.** Kliknięcie znaku, noda albo adresu IP pozwala go zablokować.

![Lista spotów na żywo](docs/spoty-pl.png)

### Pobierz i zainstaluj

1. Pobierz **DXSpider-Desk-Setup** ze strony [najnowszej wersji](../../releases/latest). To jeden plik, nic więcej nie jest potrzebne.
2. Otwórz pobrany plik. Windows może pokazać niebieskie ostrzeżenie, bo program nie ma płatnego podpisu. Kliknij **Więcej informacji**, a potem **Uruchom mimo to**. Rób tak tylko z plikiem z tej strony albo wprost od autora.

   ![Najpierw Więcej informacji, potem Uruchom mimo to](docs/windows-pl.svg)
3. Kliknij **Zainstaluj**. Program otworzy się sam, a jego ikona będzie na pulpicie.

   ![Okno instalatora z przyciskiem Zainstaluj](docs/instalator-pl.png)

Dalej prowadzi **Pomoc** w górnym pasku programu.

**Nowsza wersja:** pobierz i otwórz tak samo. Ustawienia zostają, a otwarty program instalator zamknie sam. **Odinstalowanie:** w Ustawieniach Windows, na liście aplikacji.

### Czego potrzeba

- 64-bitowy Windows 10 albo 11, bez praw administratora
- serwer z DXSpiderem 1.57 (mojo), do którego logujesz się przez SSH na dowolnym porcie, hasłem albo kluczem

### Bezpieczeństwo

- Strona programu jest dostępna tylko z tego komputera.
- Hasło do serwera ani hasło klucza nie są nigdzie zapisywane.
- Przed zmianą w użytkownikach i nodach program pyta i robi kopię.
- Program pobiera z internetu publiczny katalog dxcluster.info, gdy sprawdzasz node. Danych o Tobie nie wysyła. Instalator pobiera od Microsoftu składnik WebView2, ale tylko gdy go brakuje.

### Podziękowania

- **Dirk Koopman G1TLH**: za DXSpidera, bez którego tego programu by nie było.
- **Kin [EA3CV](https://github.com/EA3CV)**: za pracę nad DXSpiderem.

### Dla programistów

Ta część nie jest potrzebna, żeby używać programu. Do budowania potrzebny jest Node.js 24 i raz `npm install`. `start.cmd` otwiera program w przeglądarce, a własne okno ma wersja z instalatora. Testy: `npm test` (część potrzebuje `sh`, np. z Git for Windows). Instalator buduje polecenie `powershell -ExecutionPolicy Bypass -File windows\zbuduj.ps1`, gotowy plik jest w katalogu `wynik`. Przed budowaniem podnieś numer w `package.json`.

## English

A program for sysops of DX clusters running DXSpider. It adds users and nodes, shows a connection map, looks for causes of lost links, changes filters and blocks, and backs up the settings. It runs on your computer and connects to the server over SSH. Nothing has to be installed on the server.

This is an unofficial program, not made or reviewed by the DXSpider authors. Up to version 1.0.0 it was called Cluster Agent.

### What it looks like

The callsigns, addresses and passwords in the pictures are made up.

**Connection map.** See who is connected and who is not. Click a node and choose what to do with it.

![Connection map of a node with its list of users](docs/mapa-en.png)

**New node.** Fill in the fields and the program prepares the commands and the connect script. Copy them or click Run.

![New node form and the prepared commands](docs/node-en.png)

**Live spots.** Click a callsign, node or IP address to block it.

![List of live spots](docs/spoty-en.png)

### Download and install

1. Download **DXSpider-Desk-Setup** from the [latest release](../../releases/latest) page. It is a single file and you need nothing else.
2. Open the downloaded file. Windows may show a blue warning, because the program has no paid signature. Click **More info**, then **Run anyway**. Do this only with a file from this page or directly from the author.

   ![First More info, then Run anyway](docs/windows-en.svg)
3. Click **Install**. The program opens by itself and its icon will be on the desktop.

   ![Installer window with the Install button](docs/instalator-en.png)

After that, **Help** in the top bar of the program guides you. The language button is next to it.

**Newer version:** download and open it the same way. Your settings stay, and the installer closes the program for you if it is open. **Uninstalling:** in Windows Settings, in the list of apps.

### What you need

- 64-bit Windows 10 or 11, no administrator rights
- a server with DXSpider 1.57 (mojo) that you reach over SSH on any port, with a password or a key

### Security

- The program's page is available only from this computer.
- The server password and key passphrase are never saved.
- The program asks and makes a backup before changing users and nodes.
- From the internet it fetches the public dxcluster.info directory when you check a node. It sends no data about you. The installer downloads the WebView2 component from Microsoft, but only if it is missing.

### Thanks

- **Dirk Koopman G1TLH**, for DXSpider. Without it this program would not exist.
- **Kin [EA3CV](https://github.com/EA3CV)**, for the work on DXSpider.

### For developers

You do not need this part to use the program. Building requires Node.js 24 and one `npm install`. `start.cmd` opens the program in a browser; the installed version has its own window. Tests: `npm test` (some need `sh`, for example from Git for Windows). Build the installer with `powershell -ExecutionPolicy Bypass -File windows\zbuduj.ps1`; the finished file is in the `wynik` folder. Raise the version in `package.json` first. Comments in the code are in English. Program texts are written in Polish in the code, with the English versions in `public/en.js`.

## Licencja / License

[MIT](LICENSE)
