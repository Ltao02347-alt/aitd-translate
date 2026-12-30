# aitd-translate

Command-line tool and GitHub Action for [AI Token Depot Translate](https://translate.aitokendepot.com). It translates localization files and writes the results back into your project, keeping the original file structure, keys, and formatting.

## Why placeholders are safe

Strings often contain placeholders and markup such as `{name}`, `%s`, `%1$d`, ICU plural and select blocks, and HTML tags. Before translation, the service replaces each of these with a marker so the model translates only the surrounding text. After translation, it puts the original placeholders back and checks that every one is present and unchanged. If a placeholder is missing, added, or altered, that string is not accepted as a finished translation. You can review and edit any string in the web editor.

Only new or changed source strings are sent. The CLI keeps a lock file (`.aitd-translate-lock.json`) with a hash of each source string, and strings already translated are reused from translation memory.

## Quick start

1. Sign up at [https://translate.aitokendepot.com](https://translate.aitokendepot.com). New accounts get 2,000 free words.
2. Create an API token at [https://translate.aitokendepot.com/account/tokens](https://translate.aitokendepot.com/account/tokens).
3. In your project:

```bash
export AITD_API_TOKEN=your_token
npx -y github:Ltao02347-alt/aitd-translate init
npx -y github:Ltao02347-alt/aitd-translate push --max-cost 2.00
```

`init` looks for common source files such as `locales/en.json` and writes `aitd-translate.json`. Edit `targetLocales`, `sources`, and `outputs` if the defaults are not right.

## CLI

```text
aitd-translate init
aitd-translate push [--config aitd-translate.json] [--max-cost 2.50]
aitd-translate translate [--config aitd-translate.json] [--max-cost 2.50]
aitd-translate status [jobId]
```

- `init` detects the source file and writes `aitd-translate.json`.
- `push` (or `translate`) uploads new or changed strings, prints the quote, starts the job, and writes the translated files next to the source.
- `--max-cost` stops before the job starts if the quoted price is higher than the amount you set, in USD.
- `status` lists recent jobs, or shows one job when you pass its id.

Environment variables:

| Variable | Purpose |
| --- | --- |
| `AITD_API_TOKEN` | Account API token. Required for `push`, `translate`, and `status`. |
| `AITD_API_URL` | API origin. Defaults to `https://translate.aitokendepot.com`. |

Commit `aitd-translate.json` and `.aitd-translate-lock.json`. Do not commit your API token.

Example config:

```json
{
  "apiUrl": "https://translate.aitokendepot.com",
  "sourceLocale": "en",
  "targetLocales": ["ja", "de"],
  "format": "json",
  "sources": ["locales/en.json"],
  "outputs": {
    "ja": "locales/ja.json",
    "de": "locales/de.json"
  }
}
```

## GitHub Action

Store the token as a repository secret named `AITD_API_TOKEN`, then add `.github/workflows/translate.yml`:

```yaml
name: Translate
on:
  push:
    branches: [main]
    paths:
      - "locales/en.json"
      - "aitd-translate.json"

permissions:
  contents: write
  pull-requests: write

jobs:
  translate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Ltao02347-alt/aitd-translate@v0.1.0
        with:
          api-token: ${{ secrets.AITD_API_TOKEN }}
          config-path: aitd-translate.json
          max-cost: "2.00"
```

The action runs the CLI from this repository, then opens or updates a pull request from a branch named `aitd-translate/<branch>` with the translated files. If nothing changed, it does not open a pull request.

Inputs:

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `api-token` | yes | | Account API token |
| `config-path` | no | `aitd-translate.json` | Path to the config file |
| `max-cost` | no | empty | Maximum job cost in USD |
| `api-url` | no | `https://translate.aitokendepot.com` | API origin |

The workflow needs `contents: write` and `pull-requests: write`.

## Supported formats

- JSON
- YAML
- Apple `.strings`
- Android `strings.xml`
- gettext `.po`
- Flutter `.arb`

## Pricing

- $1.50 per 1,000 source words, per target language.
- $0.50 minimum per paid job.
- 2,000 free words for each new account.
- Only new or changed strings are billed. Strings reused from translation memory are not billed again.
- You are never charged more than the quote shown before the job starts.
- Approved open-source projects get a free monthly allowance.

See [https://translate.aitokendepot.com/pricing](https://translate.aitokendepot.com/pricing) for details.

## Privacy

The CLI uploads the source strings it needs to translate. Do not put other people's personal data in those files. See the [terms](https://translate.aitokendepot.com/terms) and [privacy policy](https://translate.aitokendepot.com/privacy).

## License

MIT. Copyright (c) 2026 Kyoden Co., Ltd.
