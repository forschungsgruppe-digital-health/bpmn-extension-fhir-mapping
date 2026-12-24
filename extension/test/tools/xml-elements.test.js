import { describe, expect, it } from 'vitest';
import { extractElement, readElements } from '../../../tools/lib/xml-elements.mjs';

describe('elements of an XML document', () => {
  it('resolves default namespaces and prefixes, and ends each scope with its element', () => {
    const elements = readElements(`<?xml version="1.0"?>
      <a xmlns="urn:default" xmlns:p='urn:p'>
        <b xmlns="urn:inner"><c/><p:d/></b>
        <e/>
        <q:f xmlns:q="urn:q"/>
        <q:g/>
      </a>`);
    expect(elements.map(({ tag, name, namespace }) => [tag, name, namespace])).toEqual([
      ['a', 'a', 'urn:default'],
      ['b', 'b', 'urn:inner'],
      ['c', 'c', 'urn:inner'],
      ['p:d', 'd', 'urn:p'],
      ['e', 'e', 'urn:default'],
      ['q:f', 'f', 'urn:q'],
      ['q:g', 'g', undefined]
    ]);
    expect(readElements('<a/>')[0].namespace).toBeUndefined();
  });

  it('reads attributes in both kinds of quotes, also with markup characters in them', () => {
    const [element, ...others] = readElements(`<a one="x > y" two = 'say "z"'
      three="<b/>"/>`);
    expect(element.attributes).toEqual({ one: 'x > y', two: 'say "z"', three: '<b/>' });
    expect(others).toEqual([]);
  });

  it('skips comments, CDATA sections, processing instructions and the document type', () => {
    const elements = readElements('<!DOCTYPE a><a><!-- <b/> --><![CDATA[<c/>]]><?pi <d/> ?><e/></a>');
    expect(elements.map(({ tag }) => tag)).toEqual(['a', 'e']);
  });

  it('extracts an element with the namespaces it inherits, and with its comments', () => {
    const xml = '<a xmlns="urn:default" xmlns:p="urn:p" xmlns:q="urn:q"><!-- first --><p:b xmlns:q="urn:own" id="1"><!-- in --><c/></p:b></a>';
    const extracted = extractElement(xml, readElements(xml).find(({ name }) => name === 'b'));
    expect(extracted).toBe('<p:b xmlns="urn:default" xmlns:p="urn:p" xmlns:q="urn:own" id="1"><!-- in --><c/></p:b>');
    expect(readElements(extracted).map(({ namespace }) => namespace)).toEqual(['urn:p', 'urn:default']);
    expect(extractElement('<a><b/></a>', readElements('<a><b/></a>')[1])).toBe('<b/>');
  });
});
