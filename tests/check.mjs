import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {readFileSync, readdirSync} from 'node:fs'
import {decode, split, prepare, locate} from '../docs/core.js'
import {archive} from "../docs/epub.js"

const root = new URL('../docs/', import.meta.url)
const read = name => readFileSync(new URL(name, root), 'utf8')
const site = new URL('https://example.org/reader/')
const manifest = JSON.parse(read('app.webmanifest'))
for (const key of ['scope', 'start_url']) {
  assert.equal(new URL(manifest[key], site).href, site.href)
}
const paths = JSON.parse(read('sw.js').match(/^const files=(\[.*\])$/m)[1].replaceAll("'", '"'))
assert.equal(paths.length, new Set(paths).size)
assert(paths.includes('./'))
const assets = readdirSync(fileURLToPath(root), {recursive:true,withFileTypes:true})
  .filter(entry => entry.isFile() && !['.nojekyll','sw.js'].includes(entry.name))
  .map(entry => pathToFileURL(join(entry.parentPath,entry.name)).href)
for (const path of [...paths, ...manifest.icons.map(icon=>icon.src)]) {
  assert(new URL(path, site).href.startsWith(site.href))
  if (path !== './') assert(assets.includes(new URL(path,root).href), path)
}
assert.equal(assets.length + 1, paths.length)
assert.equal(decode(Uint8Array.of(0xd6,0xd0,0xce,0xc4).buffer).text,'中文')
const content = Array.from({length:3500},(_,i) =>
  '第'+(i+1)+'章 测试\n'+'只用于验证分页和定位的合成段落。'.repeat(45)).join('\n')
const book = prepare(split(content))
assert.equal(book.toc.length,3500)
assert.equal(locate(book.starts,book.toc[3197].start+17),3197)
const long = prepare(split('第一章 测试\n'+'字'.repeat(11999)+'🌱'+'叶'.repeat(12345)))
assert(long.parts.every(p=>p.text.length<=12000 && !/[\ud800-\udbff]$/.test(p.text)))
assert.throws(()=>archive(new Uint8Array(16).buffer))
console.log('PASS — manifest, cache coverage, encoding, 3500 chapters, segmentation, invalid EPUB')
