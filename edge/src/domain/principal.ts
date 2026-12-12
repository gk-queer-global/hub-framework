/** Who is making a request, as far as the hub cares. */
export class Principal {
  private static readonly anonymousPrincipal = new Principal('anonymous');
  private static readonly adminPrincipal = new Principal('admin');

  private constructor(readonly role: 'anonymous' | 'admin') {}

  static anonymous(): Principal {
    return Principal.anonymousPrincipal;
  }

  static admin(): Principal {
    return Principal.adminPrincipal;
  }

  get isAdmin(): boolean {
    return this.role === 'admin';
  }
}
