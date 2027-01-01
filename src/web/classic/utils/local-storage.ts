// Adapted from 2.0: thin aliases over the shared 2.1 store. `readUser()`
// returns the normalized record (every 2.1 field filled), so the classic
// "mutate then save" pattern keeps `schemaVersion`, `preferences`, `streak`,
// `reviewSchedule`, and the other new fields.
import { User } from "@/types/user";
import { readUser, writeUser } from "@/utils/user-store";

export const saveInlocalStorage = (user: User): void => {
    writeUser(user);
};

export const readFromlocalStorage = (): User | null => readUser();
