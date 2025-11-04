const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const db = require('../config/database');
const authMiddleware = require('../middleware/auth');

// Get all lists for the authenticated user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const [lists] = await db.query(
      `SELECT DISTINCT l.*, 
        CASE 
          WHEN l.user_id = ? THEN 'owner'
          WHEN sl.permission IS NOT NULL THEN sl.permission
          ELSE NULL
        END as user_role,
        u.username as owner_username,
        COUNT(DISTINCT tl.todo_id) as todo_count
      FROM lists l
      LEFT JOIN shared_lists sl ON l.id = sl.list_id AND sl.shared_with_user_id = ?
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN todo_lists tl ON l.id = tl.list_id
      WHERE l.user_id = ? OR sl.shared_with_user_id = ?
      GROUP BY l.id
      ORDER BY l.created_at DESC`,
      [req.user.userId, req.user.userId, req.user.userId, req.user.userId]
    );

    res.json({ lists });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Create a new list
router.post(
  '/',
  [
    authMiddleware,
    body('name').trim().notEmpty().withMessage('Le nom est requis')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { name, color } = req.body;

      const [result] = await db.query(
        'INSERT INTO lists (name, color, user_id) VALUES (?, ?, ?)',
        [name, color || '#3B82F6', req.user.userId]
      );

      const [newList] = await db.query('SELECT * FROM lists WHERE id = ?', [result.insertId]);

      res.status(201).json({
        message: 'Liste créée avec succès',
        list: newList[0]
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Erreur serveur', error: error.message });
    }
  }
);

// Get todos in a list
router.get('/:id/todos', authMiddleware, async (req, res) => {
  try {
    const [todos] = await db.query(
      `SELECT t.*, u.username as owner_username
      FROM todos t
      JOIN todo_lists tl ON t.id = tl.todo_id
      JOIN lists l ON tl.list_id = l.id
      LEFT JOIN users u ON t.user_id = u.id
      WHERE l.id = ? AND (l.user_id = ? OR l.id IN (
        SELECT list_id FROM shared_lists WHERE shared_with_user_id = ?
      ))
      ORDER BY t.created_at DESC`,
      [req.params.id, req.user.userId, req.user.userId]
    );

    res.json({ todos });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Add todo to list
router.post('/:id/todos/:todoId', authMiddleware, async (req, res) => {
  try {
    // Check if user has access to the list
    const [lists] = await db.query(
      `SELECT l.* FROM lists l
      LEFT JOIN shared_lists sl ON l.id = sl.list_id AND sl.shared_with_user_id = ?
      WHERE l.id = ? AND (l.user_id = ? OR sl.permission = 'edit')`,
      [req.user.userId, req.params.id, req.user.userId]
    );

    if (lists.length === 0) {
      return res.status(404).json({ message: 'Liste non trouvée ou permission refusée' });
    }

    // Check if user has access to the todo
    const [todos] = await db.query(
      `SELECT t.* FROM todos t
      LEFT JOIN shared_todos st ON t.id = st.todo_id AND st.shared_with_user_id = ?
      WHERE t.id = ? AND (t.user_id = ? OR st.todo_id IS NOT NULL)`,
      [req.user.userId, req.params.todoId, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou permission refusée' });
    }

    await db.query(
      'INSERT IGNORE INTO todo_lists (todo_id, list_id) VALUES (?, ?)',
      [req.params.todoId, req.params.id]
    );

    res.json({ message: 'Tâche ajoutée à la liste avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Share a list with another user
router.post('/:id/share', authMiddleware, async (req, res) => {
  try {
    const { email, permission } = req.body;

    if (!email || !permission || !['view', 'edit'].includes(permission)) {
      return res.status(400).json({ message: 'Email et permission (view/edit) requis' });
    }

    // Check if user owns the list
    const [lists] = await db.query(
      'SELECT * FROM lists WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (lists.length === 0) {
      return res.status(404).json({ message: 'Liste non trouvée ou vous n\'êtes pas le propriétaire' });
    }

    // Find user to share with
    const [users] = await db.query('SELECT id FROM users WHERE email = ?', [email]);

    if (users.length === 0) {
      return res.status(404).json({ message: 'Utilisateur non trouvé' });
    }

    const sharedWithUserId = users[0].id;

    if (sharedWithUserId === req.user.userId) {
      return res.status(400).json({ message: 'Vous ne pouvez pas partager avec vous-même' });
    }

    // Share the list
    await db.query(
      'INSERT INTO shared_lists (list_id, shared_with_user_id, permission) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE permission = ?',
      [req.params.id, sharedWithUserId, permission, permission]
    );

    res.json({ message: 'Liste partagée avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Update a list
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { name, color } = req.body;

    // Check if user owns the list or has edit permission
    const [lists] = await db.query(
      `SELECT l.* FROM lists l
      LEFT JOIN shared_lists sl ON l.id = sl.list_id AND sl.shared_with_user_id = ?
      WHERE l.id = ? AND (l.user_id = ? OR sl.permission = 'edit')`,
      [req.user.userId, req.params.id, req.user.userId]
    );

    if (lists.length === 0) {
      return res.status(404).json({ message: 'Liste non trouvée ou permission refusée' });
    }

    const updates = [];
    const values = [];

    if (name !== undefined) {
      updates.push('name = ?');
      values.push(name);
    }
    if (color !== undefined) {
      updates.push('color = ?');
      values.push(color);
    }

    if (updates.length === 0) {
      return res.status(400).json({ message: 'Aucune donnée à mettre à jour' });
    }

    values.push(req.params.id);

    await db.query(
      `UPDATE lists SET ${updates.join(', ')} WHERE id = ?`,
      values
    );

    const [updatedList] = await db.query('SELECT * FROM lists WHERE id = ?', [req.params.id]);

    res.json({
      message: 'Liste mise à jour avec succès',
      list: updatedList[0]
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Delete a list
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    // Check if user owns the list
    const [lists] = await db.query(
      'SELECT * FROM lists WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (lists.length === 0) {
      return res.status(404).json({ message: 'Liste non trouvée ou vous n\'êtes pas le propriétaire' });
    }

    await db.query('DELETE FROM lists WHERE id = ?', [req.params.id]);

    res.json({ message: 'Liste supprimée avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

module.exports = router;
