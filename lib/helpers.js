const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const adviceState = Symbol("adviceState");

function adviseBefore(object, method, fn) {
  const { Disposable } = require("lumine");
  let state = object[method]?.[adviceState];
  if (!state || state.object !== object || state.method !== method) {
    const ownDescriptor = Object.getOwnPropertyDescriptor(object, method);
    const original = object[method];
    const entries = [];
    const wrapper = function (...args) {
      const pending = entries.slice();
      for (let index = pending.length - 1; index >= 0; index--) {
        const entry = pending[index];
        if (entry.active) {
          const result = entry.fn.apply(this, args);
          if (result === false) return;
          if (result?.then) return result;
        }
      }
      return original.apply(this, args);
    };
    state = { object, method, ownDescriptor, entries, wrapper };
    Object.defineProperty(wrapper, adviceState, { value: state });
    object[method] = wrapper;
  }

  const entry = { fn, active: true };
  state.entries.push(entry);
  return new Disposable(() => {
    entry.active = false;
    const index = state.entries.indexOf(entry);
    if (index !== -1) state.entries.splice(index, 1);
    if (state.entries.length > 0 || object[method] !== state.wrapper) return;

    if (state.ownDescriptor) {
      Object.defineProperty(object, method, state.ownDescriptor);
    } else {
      delete object[method];
    }
  });
}

function syntaxUnavailable(editor, { deferDormant = false } = {}) {
  if (editor.getGrammar() === lumine.grammars.nullGrammar) return true;
  const availability = editor.getSyntaxAvailability?.();
  return (
    availability?.available === false ||
    (deferDormant && availability?.deferred === true) ||
    Boolean(editor.getBuffer().getLanguageMode().error)
  );
}

module.exports = { escapeRegExp, adviseBefore, syntaxUnavailable };
