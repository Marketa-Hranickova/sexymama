# Used to build frontend/prototype/index.html, see README.md
"""Make the Mama clickable prototype responsive (phones, tablets, desktop) and keep it one self-contained file."""
import json, re, sys
src, out = sys.argv[1], sys.argv[2]
page = open(src, encoding="utf-8").read()

m = re.search(r'(<script type="__bundler/template">\s*)(.*?)(\s*</script>)', page, re.S)
tpl = json.loads(m.group(2))

def sub(old, new, count=1):
    global tpl
    assert tpl.count(old) >= 1, old[:80]
    tpl = tpl.replace(old, new, count)

VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#FFD84D">\n'

# 1. Viewport meta (without it phones render a zoomed-out desktop page)
sub('<meta charset="utf-8">\n', '<meta charset="utf-8">\n' + VIEWPORT)

# 2. Root frame: full screen instead of a fixed 390x844 artboard; content in a centred column
sub('<div style="width: 390px; height: 844px; position: relative; overflow: hidden;',
    '<div class="m-root" style="position: relative; overflow: hidden;')
# wrap all screens in a column (closing tag goes before </x-dc>)
sub('<!-- ============ WELCOME ============ -->', '<div class="m-col">\n<!-- ============ WELCOME ============ -->')
sub('</sc-if>\n</div>\n</x-dc>', '</sc-if>\n</div>\n</div>\n</x-dc>')

# 3. Camera view grows/shrinks with the screen instead of a fixed 410px
sub('<div style="padding: 0 14px">\n<div style="position: relative; height: 410px;',
    '<div class="m-camwrap" style="padding: 0 14px">\n<div class="m-cam" style="position: relative;')

# 3b. Call screen scrolls instead of overlapping on short screens (phone in landscape)
sub('<sc-if value="{{ onCall }}" hint-placeholder-val="{{ false }}">\n<div style="height: 100%;',
    '<sc-if value="{{ onCall }}" hint-placeholder-val="{{ false }}">\n<div class="m-call m-scroll" style="height: 100%;')

# 4. Responsive + touch CSS
sub('.m-press:hover{transform:translate(-1px,-1px);filter:brightness(1.04)}',
    '@media (hover:hover){.m-press:hover{transform:translate(-1px,-1px);filter:brightness(1.04)}}')
RESP = """
html,body{height:100%;overscroll-behavior:none}
body{-webkit-text-size-adjust:100%;text-size-adjust:100%}
button,label,input{touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.m-root{width:100%;height:100vh;height:100dvh}
.m-col{position:relative;height:100%;max-width:560px;margin:0 auto;box-sizing:border-box;
  padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.m-camwrap{flex:1 1 auto;min-height:220px;display:flex;flex-direction:column}
.m-cam{flex:1 1 auto;min-height:220px}
.m-call>*{flex-shrink:0}
.m-call>.m-camwrap{flex-shrink:1}
/* tablets and computers: a framed app column on the patterned background */
@media (min-width:700px) and (min-height:700px){
  .m-col{height:calc(100% - 48px);margin:24px auto;border:3px solid #242B48;border-radius:32px;overflow:hidden;
    box-shadow:8px 8px 0 #242B48;background:inherit}
}
@media (min-width:700px) and (max-height:699px){ .m-col{max-width:520px} }
"""
sub('body{margin:0}\na{color:#242B48}', 'body{margin:0}' + RESP + 'a{color:#242B48}')

page = page[:m.start(2)] + json.dumps(tpl, ensure_ascii=False).replace("</", "<\\/") + page[m.end(2):]
# viewport also on the loader page itself
page = page.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  ' + VIEWPORT.strip().replace("\n", "\n  "), 1)
page = page.replace("<title>Mama — clickable prototype</title>", "<title>Mama: clickable prototype</title>", 1)
open(out, "w", encoding="utf-8").write(page)
print("ok", len(page))
