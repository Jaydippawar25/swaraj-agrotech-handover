"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Select } from "@/components/ui/Select";
import { OtpInput } from "@/components/ui/OtpInput";
import { Textarea } from "@/components/ui/Textarea";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Skeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { TopBar } from "@/components/layout/TopBar";

function Specimens() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isToastOpen, setIsToastOpen] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  return (
    <div className="flex flex-col gap-14 font-sans text-text">
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Buttons</h3>
          <p className="m-0 text-[13px] leading-normal text-text-secondary">Four intents, two sizes. Every state is shown as rendered, not described.</p>
        </div>
        <Card className="gap-5">
          <div className="flex flex-col gap-5">
            <div className="flex items-start gap-4 flex-wrap">
              <span className="w-19 shrink-0 pt-6 text-[12px] font-medium text-text-secondary">Primary</span>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Default</span><Button variant="primary">Sell a product</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Disabled</span><Button variant="primary" disabled>Sell a product</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Loading</span><Button variant="primary" loading>Saving</Button></div>
              </div>
            </div>
            <div className="flex items-start gap-4 flex-wrap">
              <span className="w-19 shrink-0 pt-6 text-[12px] font-medium text-text-secondary">Outline</span>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Default</span><Button variant="outline">Withdraw</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Disabled</span><Button variant="outline" disabled>Withdraw</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Loading</span><Button variant="outline" loading>Checking</Button></div>
              </div>
            </div>
            <div className="flex items-start gap-4 flex-wrap">
              <span className="w-19 shrink-0 pt-6 text-[12px] font-medium text-text-secondary">Ghost</span>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Default</span><Button variant="ghost">Invite</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Disabled</span><Button variant="ghost" disabled>Invite</Button></div>
              </div>
            </div>
            <div className="flex items-start gap-4 flex-wrap">
              <span className="w-19 shrink-0 pt-6 text-[12px] font-medium text-text-secondary">Danger</span>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Default</span><Button variant="danger">Close account</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Disabled</span><Button variant="danger" disabled>Close account</Button></div>
                <div className="flex flex-col gap-1.75"><span className="text-[11px] text-text-muted">Loading</span><Button variant="danger" loading>Removing</Button></div>
              </div>
            </div>
          </div>
          <div className="h-px bg-border" />
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[12px] font-medium text-text-secondary w-19">Small</span>
            <Button variant="primary" size="sm">Sell a product</Button>
            <Button variant="outline" size="sm">Withdraw</Button>
            <Button variant="ghost" size="sm">Invite</Button>
            <Button variant="danger" size="sm">Remove</Button>
            <Button variant="outline" size="icon" aria-label="Add">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </Button>
          </div>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Inputs</h3>
          <p className="m-0 text-[13px] leading-normal text-text-secondary">Label above, helper below. Errors replace the helper.</p>
        </div>
        <Card className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
          <Input label="Full name" placeholder="Priya Nair" helperText="As printed on your PAN card." />
          <Input label="Email" defaultValue="priya@" error helperText="Enter a complete email address." />
          <Input label="PAN number" defaultValue="ABCDE1234F" disabled helperText="Verified. Contact support to change it." />
          <PhoneInput label="Phone number" placeholder="98765 43210" helperText="We send the one-time code here." />
          <Select label="Payout method" helperText="Payouts settle in 2 working days.">
            <option>Bank transfer (NEFT)</option>
            <option>UPI</option>
            <option>Wallet balance</option>
          </Select>
          <OtpInput label="One-time code" value="482  " helperText="Sent to +91 98765 43210. Resend in 24s." />
          <Textarea label="Note for the buyer" placeholder="Delivery instructions, preferred time, anything else." helperText="Shown on the invoice. 240 characters left." />
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Cards, stat tiles, list rows</h3>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-4">
          <StatCard label="Earnings this month" value="₹48,200" subtext={
            <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>12% over August</>
          } subtextColor="text-success" />
          <StatCard label="Pending commission" value="₹6,340" subtext="Clears on 5 October" />
          <StatCard label="Team size" value="128" subtext="9 joined this week" />
          <StatCard label="Orders" value="34" subtext="3 awaiting dispatch" />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Rank and rewards</h3>
        </div>
        <Card className="gap-6">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Badge variant="gold" icon={<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4h8v4a4 4 0 0 1-8 0z" /><path d="M12 12v4M9 20h6" /></svg>}>Gold seller</Badge>
            <Badge variant="silver">Silver</Badge>
            <Badge variant="platinum" icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}>Platinum</Badge>
            <Badge variant="success">Active</Badge>
            <Badge variant="warning">Pending</Badge>
            <Badge variant="danger">Failed</Badge>
          </div>
          <div className="border border-border rounded-lg bg-gold-soft p-5 flex flex-col gap-3.5">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-[14px] font-semibold text-text">Next reward: Platinum trip</span>
              <span className="font-display text-[15px] tabular-nums text-gold">1,240 / 2,000</span>
            </div>
            <ProgressBar value={62} />
            <span className="text-[12px] text-text-secondary">760 points to go. Points reset on 31 December.</span>
          </div>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Table (Desktop & Mobile)</h3>
        </div>
        
        <div className="flex flex-col gap-8">
          {/* Desktop Table (Takes full width, container query makes it show as table) */}
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium text-text-muted">Wide container</span>
            <Table>
              <Thead>
                <Tr>
                  <Th>Date</Th>
                  <Th>Order</Th>
                  <Th>Buyer</Th>
                  <Th align="right">Commission</Th>
                  <Th align="right">Status</Th>
                </Tr>
              </Thead>
              <Tbody>
                <Tr>
                  <Td label="Date" className="text-text-secondary tabular-nums whitespace-nowrap">28 Aug</Td>
                  <Td label="Order" className="text-text-secondary tabular-nums whitespace-nowrap">#SA-4821</Td>
                  <Td label="Buyer">Kavita Patil</Td>
                  <Td label="Commission" align="right" className="font-display tabular-nums">₹1,240</Td>
                  <Td label="Status" align="right"><Badge variant="success" size="sm">Paid</Badge></Td>
                </Tr>
                <Tr>
                  <Td label="Date" className="text-text-secondary tabular-nums whitespace-nowrap">26 Aug</Td>
                  <Td label="Order" className="text-text-secondary tabular-nums whitespace-nowrap">#SA-4809</Td>
                  <Td label="Buyer">Sameer Deshpande</Td>
                  <Td label="Commission" align="right" className="font-display tabular-nums">₹860</Td>
                  <Td label="Status" align="right"><Badge variant="warning" size="sm">Pending</Badge></Td>
                </Tr>
              </Tbody>
            </Table>
          </div>

          {/* Mobile Table (Restricted width to force container query into stacked mode) */}
          <div className="flex flex-col gap-2 max-w-90">
            <span className="text-[12px] font-medium text-text-muted">Narrow container (Mobile view)</span>
            <Table>
              <Thead>
                <Tr>
                  <Th>Date</Th>
                  <Th>Order</Th>
                  <Th>Buyer</Th>
                  <Th align="right">Commission</Th>
                  <Th align="right">Status</Th>
                </Tr>
              </Thead>
              <Tbody>
                <Tr>
                  <Td label="Date" className="text-text-secondary tabular-nums whitespace-nowrap">28 Aug</Td>
                  <Td label="Order" className="text-text-secondary tabular-nums whitespace-nowrap">#SA-4821</Td>
                  <Td label="Buyer">Kavita Patil</Td>
                  <Td label="Commission" align="right" className="font-display tabular-nums">₹1,240</Td>
                  <Td label="Status" align="right"><Badge variant="success" size="sm">Paid</Badge></Td>
                </Tr>
                <Tr>
                  <Td label="Date" className="text-text-secondary tabular-nums whitespace-nowrap">26 Aug</Td>
                  <Td label="Order" className="text-text-secondary tabular-nums whitespace-nowrap">#SA-4809</Td>
                  <Td label="Buyer">Sameer Deshpande</Td>
                  <Td label="Commission" align="right" className="font-display tabular-nums">₹860</Td>
                  <Td label="Status" align="right"><Badge variant="warning" size="sm">Pending</Badge></Td>
                </Tr>
              </Tbody>
            </Table>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Overlays & Skeletons</h3>
        </div>
        <Card className="gap-6">
          <div className="flex gap-4 flex-wrap">
            <Button variant="outline" onClick={() => setIsModalOpen(true)}>Open Glass Modal</Button>
            <Button variant="outline" onClick={() => setIsToastOpen(true)}>Show Glass Toast</Button>
            
            <div className="relative">
              <Button variant="outline" onClick={() => setIsDropdownOpen(!isDropdownOpen)}>
                Toggle Dropdown
              </Button>
              {isDropdownOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-11 w-53 z-50 glass rounded-lg p-1.5 animate-[sw-dialog-in_150ms_cubic-bezier(0.2,0.6,0.2,1)]"
                >
                  <div className="px-2.5 pt-2 pb-2.5 border-b border-border mb-1.5">
                    <div className="text-[13px] font-semibold text-text">Priya Nair</div>
                    <div className="text-[12px] text-text-muted">Gold seller · ID 40218</div>
                  </div>
                  <a href="#profile" className="flex items-center h-8.5 px-2.5 rounded-sm no-underline text-text text-[13px] hover:bg-surface-muted">
                    Profile
                  </a>
                  <a href="#bank" className="flex items-center h-8.5 px-2.5 rounded-sm no-underline text-text text-[13px] hover:bg-surface-muted">
                    Bank details
                  </a>
                  <div className="h-px bg-border my-1.5 mx-1" />
                  <button className="flex items-center w-full h-8.5 px-2.5 rounded-sm bg-transparent border-none text-danger text-[13px] text-left hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]">
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3.5">
            <span className="text-[12px] text-text-muted">Skeleton</span>
            <div className="flex items-center gap-3">
              <Skeleton className="w-9 h-9 rounded-full" />
              <div className="flex flex-col gap-1.75 flex-1">
                <Skeleton className="h-2.5 w-[52%] rounded-full" />
                <Skeleton className="h-2.5 w-[34%] rounded-full" />
              </div>
            </div>
            <Skeleton className="h-2.5 w-full rounded-full" />
            <Skeleton className="h-2.5 w-[78%] rounded-full" />
          </div>
        </Card>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title="Glass Modal"
          description="This modal now uses the frosted glass treatment."
          actions={
            <Button variant="primary" onClick={() => setIsModalOpen(false)}>Done</Button>
          }
        />
        <Toast 
          isOpen={isToastOpen} 
          onClose={() => setIsToastOpen(false)} 
          title="Action completed" 
          description="Your toast is now glassified."
        />
      </section>
    </div>
  );
}

export function StyleguideContent() {
  return (
    <div className="flex flex-col bg-bg min-h-screen">
      <TopBar />
      <main className="flex-1 w-full max-w-290 mx-auto p-4 md:py-10 md:px-[clamp(16px,3vw,32px)] pb-30 flex flex-col gap-14">
        <section className="flex flex-col gap-3 max-w-170">
          <h2 className="m-0 font-display text-[38px] leading-[1.1] font-medium tracking-[-0.02em] text-text">Styleguide</h2>
          <p className="m-0 text-[15px] leading-[1.65] text-text-secondary text-pretty">
            Rendering all components in light and dark mode.
          </p>
        </section>

        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Components in light</h3>
          </div>
          <div className="theme-light border border-border rounded-xl bg-bg p-[clamp(16px,2.4vw,28px)] text-text">
            <Specimens />
          </div>
        </section>

        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-text">Components in dark</h3>
          </div>
          <div className="theme-dark dark border border-border rounded-xl bg-bg p-[clamp(16px,2.4vw,28px)] text-text">
            <Specimens />
          </div>
        </section>
      </main>
    </div>
  );
}
