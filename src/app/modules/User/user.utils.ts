import { User } from '@prisma/client';

const withoutPassword = (user: User) => {
  const { password: _password, ...rest } = user;
  return rest;
};

export default withoutPassword;
