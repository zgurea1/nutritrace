import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from '@formatjs/icu-messageformat-parser';
import { translateUiText } from '../src/lib/ui-text.js';
const en=JSON.parse(fs.readFileSync(new URL('../src/i18n/en.json',import.meta.url)));
const ro=JSON.parse(fs.readFileSync(new URL('../src/i18n/ro.json',import.meta.url)));
const flatten=(o,p='')=>Object.entries(o).flatMap(([k,v])=>typeof v==='string'?[[p+k,v]]:flatten(v,p+k+'.'));
const english=Object.fromEntries(flatten(en)),romanian=Object.fromEntries(flatten(ro));
function argumentsOf(text){const names=new Set();function visit(nodes){for(const n of nodes){if([1,2,3,4,5,6].includes(n.type))names.add(n.value);if(n.options)for(const o of Object.values(n.options))visit(o.value);if(n.children)visit(n.children);}}visit(parse(text,{ignoreTag:true}));return [...names].sort();}
test('Romanian covers every English interface message and preserves ICU arguments',()=>{for(const[k,v]of Object.entries(english)){assert.equal(typeof romanian[k],'string',k);assert.ok(romanian[k].trim(),k);assert.deepEqual(argumentsOf(romanian[k]),argumentsOf(v),k);}});
test('Built-in unit labels translate without changing custom values',()=>{const format=k=>romanian[k];assert.equal(translateUiText('liter',format),'litru');assert.equal(translateUiText('Name',format),'Denumire');assert.equal(translateUiText('Volume',format),'Volum');assert.equal(translateUiText('recipientul meu personal',format),'recipientul meu personal');assert.equal(translateUiText(null,format),null);});
