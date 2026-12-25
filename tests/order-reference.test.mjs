import test from 'node:test';import assert from 'node:assert/strict';
import {formatOrderReference} from '../order-reference.mjs';
const id='0123456789ab-cdef';
test('new orders show the short code',()=>assert.equal(formatOrderReference({reference_code:'KTR482',id,order_number:'GAMabc',customer_order_number:7}),'KTR482'));
test('older orders keep the number the customer already has',()=>assert.equal(formatOrderReference({reference_code:null,id,order_number:'GAMabc',customer_order_number:7}),'AK0123456789AB'));
