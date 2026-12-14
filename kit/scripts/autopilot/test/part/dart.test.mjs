import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterChange } from './support.mjs';

const PROJECT = {
  'app/pubspec.yaml': 'name: shop\n',
  'app/lib/cart.dart': "part 'cart_total.dart';\nimport 'io_stub.dart' if (dart.library.io) 'io_real.dart';\n",
  'app/lib/cart_total.dart': "part of 'cart.dart';\n",
  'app/lib/io_stub.dart': '\n',
  'app/lib/io_real.dart': '\n',
  'app/test/cart_test.dart': "import 'package:shop/cart.dart';\n",
  'app/test/all_test.dart': "import 'parts/erase_cases.dart';\n",
  'app/test/other_test.dart': "import 'package:another/cart.dart';\n",
  'app/test/parts/erase_cases.dart': '\n',
};
const RULE = { tests: ['app/test/**/*_test.dart'] };

test('TC-touched-part-measure-02 part, conditional import, package and relative names reach the tests that hold them', () => {
  const part = (test) => ({ runs: 'part', tests: [test], of: 3 });
  assert.deepEqual(afterChange(PROJECT, { 'app/lib/cart_total.dart': "part of 'cart.dart';\nint a = 1;\n" }, RULE), part('app/test/cart_test.dart'));
  assert.deepEqual(afterChange(PROJECT, { 'app/lib/io_real.dart': 'int a = 1;\n' }, RULE), part('app/test/cart_test.dart'));
  assert.deepEqual(afterChange(PROJECT, { 'app/test/parts/erase_cases.dart': 'int a = 1;\n' }, RULE), part('app/test/all_test.dart'));
});

test('TC-touched-part-measure-02 an export, a conditional import and a name that climbs out of the project', () => {
  const base = {
    ...PROJECT,
    'app/lib/barrel.dart': "export 'inner.dart';\n",
    'app/lib/inner.dart': '\n',
    'app/lib/outside.dart': "import '../../../../elsewhere.dart';\n",
    'app/test/barrel_test.dart': "import 'package:shop/barrel.dart';\n",
  };
  const part = (test) => ({ runs: 'part', tests: [test], of: 4 });
  assert.deepEqual(afterChange(base, { 'app/lib/inner.dart': 'int a = 1;\n' }, RULE), part('app/test/barrel_test.dart'));
  assert.deepEqual(afterChange(base, { 'app/lib/io_stub.dart': 'int a = 1;\n' }, RULE), part('app/test/cart_test.dart'));
  assert.deepEqual(afterChange(base, { 'app/lib/outside.dart': 'int a = 1;\n' }, RULE), { runs: 'full', why: 'unknown', path: 'app/lib/outside.dart', of: 4 });
});
