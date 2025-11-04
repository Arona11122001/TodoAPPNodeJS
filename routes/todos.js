const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const db = require('../config/database');
const authMiddleware = require('../middleware/auth');

// Get all todos for the authenticated user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const [todos] = await db.query(
      `SELECT DISTINCT t.*, 
        CASE 
          WHEN t.user_id = ? THEN 'owner'
          WHEN st.permission IS NOT NULL THEN st.permission
          ELSE NULL
        END as user_role,
        u.username as owner_username
      FROM todos t
      LEFT JOIN shared_todos st ON t.id = st.todo_id AND st.shared_with_user_id = ?
      LEFT JOIN users u ON t.user_id = u.id
      WHERE t.user_id = ? OR st.shared_with_user_id = ?
      ORDER BY t.created_at DESC`,
      [req.user.userId, req.user.userId, req.user.userId, req.user.userId]
    );

    res.json({ todos });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Get a single todo
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const [todos] = await db.query(
      `SELECT t.*, u.username as owner_username,
        CASE 
          WHEN t.user_id = ? THEN 'owner'
          WHEN st.permission IS NOT NULL THEN st.permission
          ELSE NULL
        END as user_role
      FROM todos t
      LEFT JOIN shared_todos st ON t.id = st.todo_id AND st.shared_with_user_id = ?
      LEFT JOIN users u ON t.user_id = u.id
      WHERE t.id = ? AND (t.user_id = ? OR st.shared_with_user_id = ?)`,
      [req.user.userId, req.user.userId, req.params.id, req.user.userId, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée' });
    }

    res.json({ todo: todos[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Create a new todo
router.post(
  '/',
  [
    authMiddleware,
    body('title').trim().notEmpty().withMessage('Le titre est requis'),
    body('priority').optional().isIn(['low', 'medium', 'high'])
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { title, description, priority, due_date } = req.body;

      const [result] = await db.query(
        'INSERT INTO todos (title, description, priority, due_date, user_id) VALUES (?, ?, ?, ?, ?)',
        [title, description || null, priority || 'medium', due_date || null, req.user.userId]
      );

      const [newTodo] = await db.query('SELECT * FROM todos WHERE id = ?', [result.insertId]);

      res.status(201).json({
        message: 'Tâche créée avec succès',
        todo: newTodo[0]
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Erreur serveur', error: error.message });
    }
  }
);

// Update a todo
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { title, description, completed, priority, due_date } = req.body;

    // Check if user owns the todo or has edit permission
    const [todos] = await db.query(
      `SELECT t.*, st.permission
      FROM todos t
      LEFT JOIN shared_todos st ON t.id = st.todo_id AND st.shared_with_user_id = ?
      WHERE t.id = ? AND (t.user_id = ? OR st.permission = 'edit')`,
      [req.user.userId, req.params.id, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou permission refusée' });
    }

    const updates = [];
    const values = [];

    if (title !== undefined) {
      updates.push('title = ?');
      values.push(title);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      values.push(description);
    }
    if (completed !== undefined) {
      updates.push('completed = ?');
      values.push(completed);
    }
    if (priority !== undefined) {
      updates.push('priority = ?');
      values.push(priority);
    }
    if (due_date !== undefined) {
      updates.push('due_date = ?');
      values.push(due_date);
    }

    if (updates.length === 0) {
      return res.status(400).json({ message: 'Aucune donnée à mettre à jour' });
    }

    values.push(req.params.id);

    await db.query(
      `UPDATE todos SET ${updates.join(', ')} WHERE id = ?`,
      values
    );

    const [updatedTodo] = await db.query('SELECT * FROM todos WHERE id = ?', [req.params.id]);

    res.json({
      message: 'Tâche mise à jour avec succès',
      todo: updatedTodo[0]
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Delete a todo
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    // Check if user owns the todo
    const [todos] = await db.query(
      'SELECT * FROM todos WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou vous n\'êtes pas le propriétaire' });
    }

    await db.query('DELETE FROM todos WHERE id = ?', [req.params.id]);

    res.json({ message: 'Tâche supprimée avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Share a todo with another user
router.post('/:id/share', authMiddleware, async (req, res) => {
  try {
    const { email, permission } = req.body;

    if (!email || !permission || !['view', 'edit'].includes(permission)) {
      return res.status(400).json({ message: 'Email et permission (view/edit) requis' });
    }

    // Check if user owns the todo
    const [todos] = await db.query(
      'SELECT * FROM todos WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou vous n\'êtes pas le propriétaire' });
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

    // Share the todo
    await db.query(
      'INSERT INTO shared_todos (todo_id, shared_with_user_id, permission) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE permission = ?',
      [req.params.id, sharedWithUserId, permission, permission]
    );

    res.json({ message: 'Tâche partagée avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Get users with whom a todo is shared
router.get('/:id/shared', authMiddleware, async (req, res) => {
  try {
    // Check if user owns the todo
    const [todos] = await db.query(
      'SELECT * FROM todos WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou vous n\'êtes pas le propriétaire' });
    }

    const [sharedWith] = await db.query(
      `SELECT u.id, u.username, u.email, st.permission, st.shared_at
      FROM shared_todos st
      JOIN users u ON st.shared_with_user_id = u.id
      WHERE st.todo_id = ?`,
      [req.params.id]
    );

    res.json({ sharedWith });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

// Remove share
router.delete('/:id/share/:userId', authMiddleware, async (req, res) => {
  try {
    // Check if user owns the todo
    const [todos] = await db.query(
      'SELECT * FROM todos WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.userId]
    );

    if (todos.length === 0) {
      return res.status(404).json({ message: 'Tâche non trouvée ou vous n\'êtes pas le propriétaire' });
    }

    await db.query(
      'DELETE FROM shared_todos WHERE todo_id = ? AND shared_with_user_id = ?',
      [req.params.id, req.params.userId]
    );

    res.json({ message: 'Partage supprimé avec succès' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Erreur serveur', error: error.message });
  }
});

module.exports = router;
