/**
 * State shared by the parts that manage generated comments: the switch
 * (`FhirMappingCommentVisibility`), the command handlers and the behaviour.
 *
 * - `visible`: whether generated comments are part of the diagram.
 * - `syncing`: set while one of the parts changes generated comments itself.
 *   The behaviour then leaves the commands that this causes alone, so that a
 *   comment is not created or removed a second time from within its own
 *   command.
 */
export default function GeneratedCommentState() {
  this.visible = false;
  this.syncing = false;
}

/**
 * Run `fn` with `syncing` set, and restore the previous value afterwards —
 * also when `fn` throws, and when calls are nested.
 *
 * @param {Function} fn - Changes generated comments.
 * @returns {*} What `fn` returns.
 */
GeneratedCommentState.prototype.withoutSync = function(fn) {
  const before = this.syncing;
  this.syncing = true;
  try {
    return fn();
  } finally {
    this.syncing = before;
  }
};
