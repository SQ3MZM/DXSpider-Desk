import test from 'node:test';
import assert from 'node:assert/strict';
import { searchable, searchUrl } from '../public/search.js';

test('no passwords, addresses, directories or callsigns go to the search engine', () => {
  for (const [text, secret] of [
    ["error: 'passwd' => 'tajne1' in user", /tajne1/], ['bad password: tajne1 again', /tajne1/], ['złe hasło tajne1', /tajne1/],
    ['connect 192.168.1.20:7300 refused', /192|7300/], ['connect 2001:db8::15 refused', /2001|db8/], ['host dx.sp0aaa.pl:7300 timeout', /sp0aaa|7300/],
    ['mail jan@example.org', /jan|example/], ['open /home/jan/spider/x failed', /jan|home/], ['SR0XXX-2 and sp0aaa-9 dropped', /sr0xxx|sp0aaa/i],
  ]) assert.doesNotMatch(searchable(text), secret, text);
});

test('the error text stays readable and the address is valid', () => {
  assert.equal(searchable(`Can't locate JSON/XS.pm in @INC at /spider/perl/DXDebug.pm line 12.`).replace(/\s/g, ' ').includes('DXDebug.pm line 12'), true);
  assert.equal(searchable('Undefined subroutine &DB::File::x called at cluster.pl line 7'), 'Undefined subroutine &DB::File::x called at cluster.pl line 7');
  assert.equal(searchUrl('"SR0XXX-2" a&b'), 'https://www.google.com/search?q=%22SR0XXX-2%22%20a%26b');
});
