(function () {
    var PLACEHOLDER = "品番・キーワード";
    var EMPTY_MESSAGE = "該当する商品が見つかりませんでした";
    var HIDDEN_CLASS = "product-search-hidden";

    function normalize(value) {
        return String(value || "")
            .normalize("NFKC")
            .toLowerCase()
            .replace(/[\s\u3000]+/g, "");
    }

    function stripJoiners(value) {
        return value.replace(/[-‐‑‒–—―ー－_./]/g, "");
    }

    function matchesQuery(haystack, query) {
        var text = normalize(haystack);
        var needle = normalize(query);
        if (!needle) return true;
        if (text.indexOf(needle) !== -1) return true;
        var compactNeedle = stripJoiners(needle);
        return compactNeedle !== "" && stripJoiners(text).indexOf(compactNeedle) !== -1;
    }

    function isProductCard(el) {
        if (!el || el.nodeType !== 1) return false;
        if (!el.querySelector("h2")) return false;
        var className = el.className || "";
        return className.indexOf("bg-white") !== -1 && className.indexOf("rounded-lg") !== -1;
    }

    function collectSearchables(main) {
        var cards = [];
        var groups = [];

        Array.prototype.forEach.call(main.children, function (child) {
            if (child.querySelector('input[placeholder="' + PLACEHOLDER + '"]')) return;

            if (isProductCard(child)) {
                cards.push(child);
                return;
            }

            var nested = Array.prototype.filter.call(child.children, isProductCard);
            if (nested.length) {
                groups.push({ container: child, cards: nested });
                nested.forEach(function (card) {
                    cards.push(card);
                });
            }
        });

        return { cards: cards, groups: groups };
    }

    function setHidden(el, hidden) {
        el.classList.toggle(HIDDEN_CLASS, hidden);
        if (hidden) {
            el.setAttribute("aria-hidden", "true");
        } else {
            el.removeAttribute("aria-hidden");
        }
    }

    function init() {
        var input = document.querySelector('main input[placeholder="' + PLACEHOLDER + '"]');
        var main = document.querySelector("main");
        if (!input || !main) return;

        var searchables = collectSearchables(main);
        if (!searchables.cards.length) return;

        var searchBar = input.closest(".flex.justify-end") || input.parentElement.parentElement;
        var emptyState = document.createElement("p");
        emptyState.className = "product-search-empty";
        emptyState.setAttribute("role", "status");
        emptyState.setAttribute("aria-live", "polite");
        emptyState.textContent = EMPTY_MESSAGE;
        emptyState.hidden = true;
        if (searchBar && searchBar.parentNode === main) {
            searchBar.insertAdjacentElement("afterend", emptyState);
        } else {
            main.insertBefore(emptyState, main.firstChild);
        }

        var icon = input.parentElement ? input.parentElement.querySelector("svg") : null;
        if (icon) {
            icon.setAttribute("role", "button");
            icon.setAttribute("tabindex", "0");
            icon.setAttribute("aria-label", "検索");
        }

        function applySearch() {
            var query = input.value;
            var visibleCount = 0;

            searchables.cards.forEach(function (card) {
                var matched = matchesQuery(card.textContent, query);
                setHidden(card, !matched);
                if (matched) visibleCount += 1;
            });

            searchables.groups.forEach(function (group) {
                var groupVisible = group.cards.some(function (card) {
                    return !card.classList.contains(HIDDEN_CLASS);
                });
                setHidden(group.container, !groupVisible);
            });

            var showEmpty = normalize(query) !== "" && visibleCount === 0;
            emptyState.hidden = !showEmpty;
        }

        input.addEventListener("input", applySearch);
        input.addEventListener("compositionend", applySearch);
        input.addEventListener("keydown", function (event) {
            if (event.key === "Enter") {
                event.preventDefault();
                applySearch();
            }
        });

        if (icon) {
            icon.addEventListener("click", function () {
                applySearch();
                input.focus();
            });
            icon.addEventListener("keydown", function (event) {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    applySearch();
                    input.focus();
                }
            });
        }

        applySearch();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
