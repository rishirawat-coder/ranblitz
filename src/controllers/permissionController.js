const { PermissionGroup, Permission } = require('../models');

const listPermissions = async (_req, res) => {
  try {
    const groups = await PermissionGroup.findAll({
      include: [{
        model: Permission,
        attributes: ['id', 'code', 'name', 'description', 'is_active']
      }],
      order: [
        ['code', 'ASC'],
        [Permission, 'code', 'ASC']
      ]
    });

    const data = groups.map(group => ({
      id: group.id,
      code: group.code,
      name: group.name,
      description: group.description,
      permissions: group.Permissions
        .filter(permission => permission.is_active)
        .map(permission => ({
          id: permission.id,
          code: permission.code,
          name: permission.name,
          description: permission.description
        }))
    }));

    return res.status(200).json({ permissions: data });
  } catch (error) {
    console.error('Failed to list permissions:', error);
    return res.status(500).json({ message: 'Failed to list permissions' });
  }
};

module.exports = {
  listPermissions
};

