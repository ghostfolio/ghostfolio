import { AdminUser } from '../admin-user.interface';

export interface AdminUserResponse extends AdminUser {
  dateOfFirstActivity?: Date;
  holdingCount: number;
}
