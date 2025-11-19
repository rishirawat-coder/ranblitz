/**
 * Build a nested tree structure for threaded comments
 * Handles deleted parents by creating placeholder nodes
 * @param {Array<Object>} comments - Array of comment objects, may include deleted parent placeholders
 * @returns {Array<Object>} - Root-level comments with nested children
 */
const buildCommentTree = (comments = []) => {
  const lookup = new Map();
  const roots = [];

  // First pass: create lookup map with all comments (including deleted parents)
  comments.forEach((comment) => {
    const prepared = {
      ...comment,
      children: []
    };
    lookup.set(comment.comment_id, prepared);
  });

  // Second pass: build parent-child relationships
  lookup.forEach((comment) => {
    if (comment.parent_comment_id) {
      const parent = lookup.get(comment.parent_comment_id);
      if (parent) {
        // Parent exists (could be deleted placeholder or real comment)
        parent.children.push(comment);
      } else {
        // Parent doesn't exist in lookup - this shouldn't happen if placeholders are created correctly
        // But handle gracefully by making it a root
        roots.push(comment);
      }
    } else {
      // Root-level comment (no parent)
      roots.push(comment);
    }
  });

  // Sort recursively by creation date
  const sortRecursive = (nodes) => {
    nodes.sort((a, b) => {
      // Handle null dates for deleted parents
      if (!a.created_at && !b.created_at) return 0;
      if (!a.created_at) return 1;
      if (!b.created_at) return -1;
      return new Date(a.created_at) - new Date(b.created_at);
    });
    nodes.forEach((node) => sortRecursive(node.children));
  };

  sortRecursive(roots);
  return roots;
};

module.exports = {
  buildCommentTree
};

