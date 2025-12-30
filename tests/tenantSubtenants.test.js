jest.mock('../src/models', () => ({
  Tenant: {
    findAll: jest.fn()
  },
  Subscription: {},
  User: {},
  Role: {},
  PlanUsage: {}
}));

const { Tenant } = require('../src/models');
const { PERMISSIONS } = require('../src/constants/permissions');
const { getSubTenantsByParentId } = require('../src/controllers/tenantController');

const createResponse = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('Tenant sub-tenants API handler', () => {
  it('returns 400 for invalid tenant id', async () => {
    const req = { params: { id: 'abc' }, user: { tenant_id: 1, permissions: [] } };
    const res = createResponse();

    await getSubTenantsByParentId(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ message: 'Invalid tenant id' });
  });

  it('returns 403 when user is not allowed to access tenant', async () => {
    const req = { params: { id: '2' }, user: { tenant_id: 1, permissions: [] } };
    const res = createResponse();

    await getSubTenantsByParentId(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ message: 'Unauthorized access to tenant' });
  });

  it('returns sub-tenants for same-tenant user', async () => {
    const mockTenants = [{ id: 10 }, { id: 11 }];
    Tenant.findAll.mockResolvedValue(mockTenants);

    const req = { params: { id: '1' }, user: { tenant_id: 1, permissions: [] } };
    const res = createResponse();

    await getSubTenantsByParentId(req, res);

    expect(Tenant.findAll).toHaveBeenCalledWith({
      where: { parent_tenant_id: 1 },
      order: [['id', 'ASC']]
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ subtenants: mockTenants });
  });

  it('returns sub-tenants when user has tenants:read permission', async () => {
    const mockTenants = [{ id: 20 }];
    Tenant.findAll.mockResolvedValue(mockTenants);

    const req = {
      params: { id: '99' },
      user: { tenant_id: 1, permissions: [PERMISSIONS.tenants.read.code] }
    };
    const res = createResponse();

    await getSubTenantsByParentId(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ subtenants: mockTenants });
  });
});

