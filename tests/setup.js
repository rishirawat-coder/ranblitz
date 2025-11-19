process.env.NODE_ENV = 'test';

afterEach(() => {
  jest.clearAllMocks();
  jest.resetModules();
});

