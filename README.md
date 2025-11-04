# Todo App Backend

API REST pour l'application de gestion de tâches collaborative.

## Installation

```bash
npm install
```

## Configuration

1. Créer une base de données MySQL :
```bash
mysql -u root -p < config/schema.sql
```

2. Copier `.env.example` vers `.env` et configurer vos variables :
```bash
cp .env.example .env
```

3. Modifier les variables dans `.env` selon votre configuration MySQL.

## Démarrage

```bash
# Mode développement
npm run dev

# Mode production
npm start
```

L'API sera disponible sur `http://localhost:5000`

## Routes API

### Authentification
- `POST /api/auth/register` - Créer un compte
- `POST /api/auth/login` - Se connecter
- `GET /api/auth/me` - Obtenir l'utilisateur connecté

### Todos
- `GET /api/todos` - Obtenir toutes les tâches
- `GET /api/todos/:id` - Obtenir une tâche
- `POST /api/todos` - Créer une tâche
- `PUT /api/todos/:id` - Modifier une tâche
- `DELETE /api/todos/:id` - Supprimer une tâche
- `POST /api/todos/:id/share` - Partager une tâche
- `GET /api/todos/:id/shared` - Voir les partages
- `DELETE /api/todos/:id/share/:userId` - Supprimer un partage

### Listes
- `GET /api/lists` - Obtenir toutes les listes
- `POST /api/lists` - Créer une liste
- `GET /api/lists/:id/todos` - Obtenir les tâches d'une liste
- `POST /api/lists/:id/todos/:todoId` - Ajouter une tâche à une liste
- `POST /api/lists/:id/share` - Partager une liste
- `PUT /api/lists/:id` - Modifier une liste
- `DELETE /api/lists/:id` - Supprimer une liste
