import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** The names in two maps, each with its value on both sides. */
const pairUp = (a, b) => [ ...new Set([ ...a.keys(), ...b.keys() ]) ].map(name => [ name, a.get(name), b.get(name) ]);

/**
 * Read the types that modules export, and compare them field by field.
 *
 * Two types are the same when they have the same fields and parameters at every
 * depth, the same of them are optional, and each accepts what the other does.
 * What a JSDoc `@property` cannot say is not compared: that a field is
 * read-only, and that there may be further fields (`[key: string]: unknown`).
 *
 * @param {string[]} files - Absolute paths of the modules.
 * @param {Record<string, string>} [contents] - Content of files that are not on disk.
 */
export function readTypes(files, contents = {}) {
  const { config } = ts.readConfigFile(`${ROOT}/tsconfig.docs.json`, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile } = host;
  host.fileExists = file => file in contents || fileExists(file);
  host.readFile = file => contents[file] ?? readFile(file);
  const program = ts.createProgram(files, options, host);
  const checker = program.getTypeChecker();

  /** The types a module exports, by name. */
  function getTypes(file) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(file));
    return new Map(checker.getExportsOfModule(module)
      .map(symbol => [ symbol.name, symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol ])
      .filter(([ , symbol ]) => symbol.flags & ts.SymbolFlags.Type)
      .map(([ name, symbol ]) => [ name, checker.getDeclaredTypeOfSymbol(symbol) ]));
  }

  /** What a module exports differently than another one, or not at all. The other one may export more. */
  function compareModules(first, second) {
    const types = getTypes(second);
    const seen = new Set();
    const describe = (path, a, b) => `${path}: ${checker.typeToString(a)} / ${checker.typeToString(b)}`;

    /** The differences between two types, each with its place. */
    function compare(path, a, b) {
      const [ x, y ] = [ split(path, a), split(path, b) ];
      const isSame = !x.object === !y.object
        && ![ a, b ].some(type => type.flags & ts.TypeFlags.Any)
        && x.others.every(type => checker.isTypeAssignableTo(type, b))
        && y.others.every(type => checker.isTypeAssignableTo(type, a));
      if (!isSame) return [ describe(path, a, b) ];
      return x.object ? compareObjects(path, x.object, y.object) : [];
    }

    function compareObjects(path, a, b) {
      if (a === b) return [];
      const generic = getGeneric(a);
      if (generic !== getGeneric(b)) return [ describe(path, a, b) ];
      const pair = `${a.id} ${b.id}`; // a type can contain itself
      if (seen.has(pair)) return [];
      seen.add(pair);
      if (generic) {
        const content = checker.getTypeArguments(b);
        return checker.getTypeArguments(a).flatMap((type, index) => compare(`${path}<${index}>`, type, content[index]));
      }
      const [ call, otherCall ] = [ a, b ].map(type => type.getCallSignatures());
      if (call.length !== otherCall.length) return [ describe(path, a, b) ];
      return [
        ...compareMembers(path, getFields(a), getFields(b), symbol => Boolean(symbol.flags & ts.SymbolFlags.Optional)),
        ...call.flatMap((signature, index) => [
          ...compareMembers(path, getParameters(signature), getParameters(otherCall[index]), symbol => checker.isOptionalParameter(symbol.valueDeclaration)),
          ...compare(`${path}()`, signature.getReturnType(), otherCall[index].getReturnType())
        ])
      ];
    }

    function compareMembers(path, members, others, isOptional) {
      return pairUp(members, others).flatMap(([ name, a, b ]) => {
        const at = `${path}${name}`;
        if (!a || !b) return [ `${at}: only in the ${a ? 'first' : 'second'}` ];
        if (isOptional(a) !== isOptional(b)) return [ `${at}: optional only in the ${isOptional(a) ? 'first' : 'second'}` ];
        return compare(at, checker.getTypeOfSymbol(a), checker.getTypeOfSymbol(b));
      });
    }

    return [ ...getTypes(first) ].flatMap(([ name, type ]) =>
      (types.has(name) ? compare(name, type, types.get(name)) : [ `${name}: only in the first` ]));
  }

  const getFields = type => new Map(type.getProperties().map(symbol => [ `.${symbol.name}`, symbol ]));
  // The name of a parameter is not part of the type, its place is.
  const getParameters = signature => new Map(signature.parameters.map((symbol, index) => [ `(${index})`, symbol ]));

  /** What `Array`, `Promise` or a tuple is apart from the types in it; `undefined` for any other type. */
  function getGeneric({ objectFlags, target }) {
    if (!(objectFlags & ts.ObjectFlags.Reference)) return undefined;
    return target.objectFlags & ts.ObjectFlags.Tuple ? `${target.readonly ? 'readonly ' : ''}[${target.elementFlags}]` : target;
  }

  /** `{ … } | string | undefined`: the part with fields, and the others. */
  function split(path, type) {
    const isObject = ({ flags, types }) => (flags & ts.TypeFlags.Intersection ? types.every(isObject) : Boolean(flags & ts.TypeFlags.Object));
    const parts = type.isUnion() ? type.types : [ type ];
    const objects = parts.filter(isObject);
    if (objects.length > 1) throw new Error(`${path}: a union of several object types cannot be compared.`);
    return { object: objects[0], others: parts.filter(part => !isObject(part)) };
  }

  return { getTypes, compareModules };
}
