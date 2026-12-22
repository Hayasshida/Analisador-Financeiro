export interface User {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  readonly expectedMonthlyIncomeCents: number | null;
  readonly financialMonthStartDay: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Category {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface RegisterUserInput {
  readonly name: string;
  readonly username: string;
  readonly password: string;
}

export interface LoginInput {
  readonly username: string;
  readonly password: string;
}

export interface App {
  readonly auth: {
    register(input: RegisterUserInput): Promise<User>;
    login(input: LoginInput): Promise<User>;
    logout(): void;
    getCurrentUser(): User | null;
  };
  readonly categories: {
    list(): Promise<Category[]>;
  };
}
