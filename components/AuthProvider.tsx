"use client";

import React, { createContext, useContext, useEffect, useState, useRef } from "react";
import { User, onIdTokenChanged, signOut as firebaseSignOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { UserProfile } from "@/lib/types";

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(!!auth);

  const handledUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!auth) {
      return;
    }

    const unsubscribe = onIdTokenChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (!currentUser) {
        handledUidRef.current = null;
        setProfile(null);
        setLoading(false);
        return;
      }

      if (currentUser.uid === handledUidRef.current) {
        // Token refresh for the same user. Do not refetch profile.
        return;
      }

      setLoading(true);
      handledUidRef.current = currentUser.uid;
      const fetchUid = currentUser.uid;

      if (db) {
        try {
          const docRef = doc(db, "users", fetchUid);
          const docSnap = await getDoc(docRef);

          if (handledUidRef.current !== fetchUid) return;

          if (docSnap.exists()) {
            setProfile({ uid: docSnap.id, ...docSnap.data() } as UserProfile);
          } else {
            setProfile(null);
          }
          setLoading(false);
        } catch (err: unknown) {
          if (handledUidRef.current !== fetchUid) return;

          console.error("Failed to load user profile:", err);
          setProfile(null);
          setLoading(false);
        }
      } else {
        if (handledUidRef.current !== fetchUid) return;
        setProfile(null);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const signOut = async () => {
    if (auth) {
      await firebaseSignOut(auth);
    }
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
