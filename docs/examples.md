# LooK examples

AI-powered product demo video generator - one command, professional results

## Example 1

```bash
node bin/repovideo.js quick https://your-app.com
```

## Example 2

```bash
git clone https://github.com/nirholas/LooK.git && cd LooK && npm install && npx playwright install chromium && npm link
```

## Example 3

```bash
look quick https://your-app.com
```

## Example 4

```bash
look demo https://your-app.com \
  --output demo.mp4 \
  --duration 30 \
  --voice nova \
  --style professional \
  --zoom-mode smart
```

## Example 5

```bash
look demo https://your-app.com --dry-run
```

## Example 6

```bash
look walkthrough https://your-app.com --max-pages 5
```

## Example 7

```bash
# Preview what pages will be visited
look walkthrough https://your-app.com --dry-run

# Focus on specific areas
look walkthrough https://your-app.com --focus pricing
look walkthrough https://your-app.com --focus technical
```

## Example 8

```bash
look serve
```


Every snippet above is taken from the [repository documentation](https://github.com/nirholas/LooK#readme).
