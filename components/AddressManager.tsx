"use client";

import React, { useState, useEffect } from "react";
import { collection, query, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { Address } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";

interface AddressManagerProps {
  onSelect?: (addressId: string) => void;
  selectedAddressId?: string | null;
  selectable?: boolean;
}

export function AddressManager({ onSelect, selectedAddressId, selectable = false }: AddressManagerProps) {
  const { user } = useAuth();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  
  // The address queued for deletion, and the result message (M5.1b, I-27:
  // no browser dialogs anywhere in the app).
  const [deleting, setDeleting] = useState<Address | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // M5.1c §4.2: the address form had no in-flight state, so there was nothing to
  // lock dismissal on — and a mid-save dismissal could leave the "unset other
  // defaults" loop half-applied.
  const [savingAddress, setSavingAddress] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: "", street: "", city: "", state: "", postalCode: "", country: "", phone: "", isDefault: false
  });

  useEffect(() => {
    if (!user || !db) return;
    const q = query(collection(db, "users", user.uid, "addresses"));
    const unsub = onSnapshot(q, (snap) => {
      const list: Address[] = [];
      snap.forEach(d => {
        list.push({ id: d.id, ...d.data() } as Address);
      });
      // If no selected address and selectable is true, try to select default
      if (selectable && !selectedAddressId && list.length > 0 && onSelect) {
        const defaultAddr = list.find(a => a.isDefault) || list[0];
        onSelect(defaultAddr.id);
      }
      setAddresses(list);
      setLoading(false);
    });
    return unsub;
    // `onSelect` is a new function on every parent render, and `selectedAddressId`
    // changes as a result of this effect's own auto-select. Including either would
    // tear down and resubscribe the snapshot listener in a loop, so the effect is
    // deliberately keyed on the identity inputs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the note above
  }, [user, selectable]);

  const handleOpenNew = () => {
    setEditingId(null);
    setFormData({ name: "", street: "", city: "", state: "", postalCode: "", country: "", phone: "", isDefault: addresses.length === 0 });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (addr: Address) => {
    setEditingId(addr.id);
    setFormData({
      name: addr.name, street: addr.street, city: addr.city, state: addr.state, 
      postalCode: addr.postalCode, country: addr.country, phone: addr.phone, isDefault: addr.isDefault
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !user) return;

    setSavingAddress(true);
    try {
      // If setting as default, we should unset others
      if (formData.isDefault) {
        for (const a of addresses) {
          if (a.isDefault && a.id !== editingId) {
            await updateDoc(doc(db, "users", user.uid, "addresses", a.id), { isDefault: false });
          }
        }
      }

      if (editingId) {
        await updateDoc(doc(db, "users", user.uid, "addresses", editingId), {
          ...formData,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, "users", user.uid, "addresses"), {
          ...formData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      setIsModalOpen(false);
    } finally {
      setSavingAddress(false);
    }
  };

  const confirmDelete = async () => {
    if (!db || !user || !deleting) return;
    setSubmitting(true);
    setDeleteError("");
    try {
      await deleteDoc(doc(db, "users", user.uid, "addresses", deleting.id));
      if (selectedAddressId === deleting.id && onSelect) {
        onSelect(""); // Clear selection
      }
      setToast("Address deleted.");
      setDeleting(null);
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : "Couldn't delete that address.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div>Loading addresses...</div>;

  return (
    <div className="w-full">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-base font-semibold">Shipping Address</h3>
        <Button variant="outline" size="sm" onClick={handleOpenNew}>Add New</Button>
      </div>
      
      {addresses.length === 0 ? (
        <div className="p-4 border border-border border-dashed rounded-md text-center text-text-secondary">
          No addresses found. Please add a shipping address.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {addresses.map(a => (
            <div key={a.id} 
              className={`p-4 border rounded-md ${selectable && selectedAddressId === a.id ? 'border-primary bg-primary/5' : 'border-border'}`}
            >
              <div className="flex justify-between items-start">
                <div 
                  className={selectable ? 'cursor-pointer flex-1' : 'flex-1'} 
                  onClick={() => selectable && onSelect && onSelect(a.id)}
                >
                  <div className="font-semibold text-title flex items-center gap-2">
                    {a.name}
                    {a.isDefault && <span className="bg-surface-muted text-meta px-2 py-0.5 rounded text-text-secondary">Default</span>}
                  </div>
                  <div className="text-body text-text-secondary mt-1">
                    {a.street}<br/>
                    {a.city}, {a.state} {a.postalCode}<br/>
                    {a.country}<br/>
                    Phone: {a.phone}
                  </div>
                </div>
                <div className="flex gap-2 ml-4">
                  <Button variant="ghost" size="sm" onClick={() => handleOpenEdit(a)}>Edit</Button>
                  <Button variant="ghost" size="sm" className="text-danger hover:bg-danger/10" onClick={() => { setDeleteError(""); setDeleting(a); }}>Delete</Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      <Modal
        isOpen={deleting !== null}
        onClose={() => {
          if (submitting) return; // M5.1c §4.2
          setDeleting(null);
        }}
        dismissible={!submitting}
        title="Delete this address?"
        description={
          deleting
            ? `${deleting.name}, ${deleting.street}, ${deleting.city} ${deleting.postalCode}. Orders already placed keep the address they were shipped to.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)} disabled={submitting}>
              Keep address
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={submitting}>
              Delete
            </Button>
          </>
        }
      >
        {deleteError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {deleteError}
          </p>
        )}
      </Modal>

      {isModalOpen && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => { if (!savingAddress) setIsModalOpen(false); }}
          dismissible={!savingAddress}
          title={editingId ? 'Edit Address' : 'Add Address'}
        >
          <div className="p-6 pt-2">
            <form onSubmit={handleSave} className="flex flex-col gap-4">
              <input required placeholder="Full Name" className="p-3 rounded border border-border" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
              <input required placeholder="Street Address" className="p-3 rounded border border-border" value={formData.street} onChange={e => setFormData({...formData, street: e.target.value})} />
              <div className="grid grid-cols-2 gap-4">
                <input required placeholder="City" className="p-3 rounded border border-border" value={formData.city} onChange={e => setFormData({...formData, city: e.target.value})} />
                <input required placeholder="State" className="p-3 rounded border border-border" value={formData.state} onChange={e => setFormData({...formData, state: e.target.value})} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <input required placeholder="Postal Code" className="p-3 rounded border border-border" value={formData.postalCode} onChange={e => setFormData({...formData, postalCode: e.target.value})} />
                <input required placeholder="Country" className="p-3 rounded border border-border" value={formData.country} onChange={e => setFormData({...formData, country: e.target.value})} />
              </div>
              <input required placeholder="Phone Number" className="p-3 rounded border border-border" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} />
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={formData.isDefault} onChange={e => setFormData({...formData, isDefault: e.target.checked})} />
                <span className="text-body">Set as default address</span>
              </label>
              <div className="flex justify-end gap-3 mt-4">
                <Button variant="ghost" onClick={() => setIsModalOpen(false)} disabled={savingAddress}>Cancel</Button>
                <Button variant="primary" type="submit" loading={savingAddress}>Save Address</Button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
