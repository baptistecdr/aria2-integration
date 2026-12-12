import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "@/platform/browser";
import { CurrentTabProvider, useCurrentTab } from "@/shared/ui/current-tab-provider";
import { mockedAsync } from "../../mocked-async";

const TabPresence = () => {
  const currentTab = useCurrentTab();
  return <div>{currentTab ? "Tab found" : "No tab"}</div>;
};

const TabUrl = () => {
  const currentTab = useCurrentTab();
  return <div>{currentTab?.url || "No tab"}</div>;
};

const TabDetails = () => {
  const currentTab = useCurrentTab();
  return (
    <div>
      {currentTab ? (
        <>
          <div>{currentTab.url}</div>
          <div>{currentTab.title}</div>
        </>
      ) : (
        "No tab"
      )}
    </div>
  );
};

const TabIncognito = () => {
  const currentTab = useCurrentTab();
  return <div>{currentTab?.incognito ? "Incognito" : "Normal"}</div>;
};

const Consumer1 = () => {
  const currentTab = useCurrentTab();
  return <div data-testid="consumer-1">{currentTab?.url || "No tab"}</div>;
};

const Consumer2 = () => {
  const currentTab = useCurrentTab();
  return <div data-testid="consumer-2">{currentTab?.id || "No id"}</div>;
};

describe("current-tab-provider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("CurrentTabProvider", () => {
    it("should provide undefined tab initially", () => {
      mockedAsync(browser.tabs.query).mockResolvedValueOnce([]);

      render(
        <CurrentTabProvider>
          <TabPresence />
        </CurrentTabProvider>,
      );

      expect(screen.getByText("No tab")).toBeInTheDocument();
      expect(browser.tabs.query).toHaveBeenCalledTimes(1);
    });

    it("should fetch and provide current tab on mount", async () => {
      const mockTab = {
        id: 1,
        url: "https://example.com",
        active: true,
      };

      mockedAsync(browser.tabs.query).mockResolvedValueOnce([mockTab] as any);

      render(
        <CurrentTabProvider>
          <TabUrl />
        </CurrentTabProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("https://example.com")).toBeInTheDocument();
        expect(browser.tabs.query).toHaveBeenCalledTimes(1);
      });
    });

    it("should handle case when no tabs are available", async () => {
      mockedAsync(browser.tabs.query).mockResolvedValueOnce([]);

      render(
        <CurrentTabProvider>
          <TabPresence />
        </CurrentTabProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("No tab")).toBeInTheDocument();
        expect(browser.tabs.query).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("useCurrentTab", () => {
    it("should return undefined when used outside CurrentTabProvider", () => {
      render(<TabPresence />);

      expect(screen.getByText("No tab")).toBeInTheDocument();
    });

    it("should return the current tab from context", async () => {
      const mockTab = {
        id: 1,
        url: "https://example.com",
        title: "Example",
        active: true,
        highlighted: true,
        pinned: false,
        incognito: false,
        windowId: 1,
      };

      mockedAsync(browser.tabs.query).mockResolvedValueOnce([mockTab] as any);

      render(
        <CurrentTabProvider>
          <TabDetails />
        </CurrentTabProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("https://example.com")).toBeInTheDocument();
        expect(screen.getByText("Example")).toBeInTheDocument();
      });
    });

    it("should provide tab info to multiple consumers", async () => {
      const mockTab = {
        id: 1,
        url: "https://example.com",
        active: true,
      };

      mockedAsync(browser.tabs.query).mockResolvedValueOnce([mockTab] as any);

      render(
        <CurrentTabProvider>
          <Consumer1 />
          <Consumer2 />
        </CurrentTabProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("consumer-1")).toHaveTextContent("https://example.com");
        expect(screen.getByTestId("consumer-2")).toHaveTextContent("1");
      });
    });

    it("should handle tab with incognito mode", async () => {
      const mockTab = {
        id: 1,
        url: "https://example.com",
        active: true,
        incognito: true,
      };

      mockedAsync(browser.tabs.query).mockResolvedValueOnce([mockTab] as any);

      render(
        <CurrentTabProvider>
          <TabIncognito />
        </CurrentTabProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("Incognito")).toBeInTheDocument();
      });
    });
  });
});
