/**
 * Built-in examples. Each problem ships LeetCode's own testcase format so the
 * input parser and the per-language harness are exercised end to end.
 */
export const EXAMPLES = [
  {
    id: 'two-sum',
    title: '1. Two Sum',
    difficulty: 'Easy',
    url: 'https://leetcode.com/problems/two-sum/',
    description: 'Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target. You may assume that each input would have exactly one solution, and you may not use the same element twice.',
    examples: [
      { name: 'Example 1', input: 'nums = [2,7,11,15], target = 9', output: '[0,1]', explanation: '2 + 7 = 9, so the indices [0, 1] are returned.' },
      { name: 'Example 2', input: 'nums = [3,2,4], target = 6', output: '[1,2]', explanation: '2 + 4 = 6, so the indices [1, 2] are returned.' },
      { name: 'Example 3', input: 'nums = [3,3], target = 6', output: '[0,1]', explanation: '3 + 3 = 6, so the indices [0, 1] are returned.' },
    ],
    hints: [
      'A brute-force search over all pairs is too slow. Start there for correctness, then optimize.',
      'For each number x, you need to find target - x. A hash map makes that lookup constant time.',
    ],
    testcase: 'nums = [2,7,11,15], target = 9',
    expected: '[0,1]',
    code: {
      python3: `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            need = target - n
            if need in seen:
                return [seen[need], i]
            seen[n] = i
        return []
`,
      javascript: `var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};
`,
      typescript: `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need)!, i];
        seen.set(nums[i], i);
    }
    return [];
}
`,
      java: `class Solution {
    public int[] twoSum(int[] nums, int target) {
        java.util.Map<Integer, Integer> seen = new java.util.HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i];
            if (seen.containsKey(need)) {
                return new int[]{seen.get(need), i};
            }
            seen.put(nums[i], i);
        }
        return new int[]{};
    }
}
`,
      cpp: `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < (int)nums.size(); i++) {
            int need = target - nums[i];
            if (seen.count(need)) return {seen[need], i};
            seen[nums[i]] = i;
        }
        return {};
    }
};
`,
      go: `func twoSum(nums []int, target int) []int {
    seen := make(map[int]int)
    for i, n := range nums {
        if j, ok := seen[target-n]; ok {
            return []int{j, i}
        }
        seen[n] = i
    }
    return []int{}
}
`,
    },
  },
  {
    id: 'valid-parentheses',
    title: '20. Valid Parentheses',
    difficulty: 'Easy',
    url: 'https://leetcode.com/problems/valid-parentheses/',
    description: "Given a string s containing just the characters '(', ')', '{', '}', '[' and ']', determine if the input string is valid. Brackets must close in the correct order and every opening bracket must have a matching closing bracket.",
    examples: [
      { name: 'Example 1', input: 's = "()"', output: 'true', explanation: '' },
      { name: 'Example 2', input: 's = "()[]{}"', output: 'true', explanation: '' },
      { name: 'Example 3', input: 's = "(]"', output: 'false', explanation: '' },
    ],
    hints: [
      'Use a stack of opening brackets.',
      'When you see a closing bracket, the top of the stack must be its match.',
    ],
    testcase: 's = "()[]{}"',
    expected: 'true',
    code: {
      python3: `class Solution:
    def isValid(self, s: str) -> bool:
        pairs = {')': '(', ']': '[', '}': '{'}
        stack = []
        for ch in s:
            if ch in pairs:
                if not stack or stack[-1] != pairs[ch]:
                    return False
                stack.pop()
            else:
                stack.append(ch)
        return not stack
`,
      javascript: `var isValid = function(s) {
    const pairs = { ')': '(', ']': '[', '}': '{' };
    const stack = [];
    for (const ch of s) {
        if (pairs[ch]) {
            if (stack.pop() !== pairs[ch]) return false;
        } else {
            stack.push(ch);
        }
    }
    return stack.length === 0;
};
`,
      typescript: `function isValid(s: string): boolean {
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const stack: string[] = [];
    for (const ch of s) {
        if (pairs[ch]) {
            if (stack.pop() !== pairs[ch]) return false;
        } else {
            stack.push(ch);
        }
    }
    return stack.length === 0;
}
`,
      java: `class Solution {
    public boolean isValid(String s) {
        java.util.Deque<Character> stack = new java.util.ArrayDeque<>();
        for (char ch : s.toCharArray()) {
            if (ch == '(' || ch == '[' || ch == '{') {
                stack.push(ch);
            } else {
                if (stack.isEmpty()) return false;
                char open = stack.pop();
                if ((ch == ')' && open != '(') ||
                    (ch == ']' && open != '[') ||
                    (ch == '}' && open != '{')) return false;
            }
        }
        return stack.isEmpty();
    }
}
`,
      cpp: `class Solution {
public:
    bool isValid(string s) {
        stack<char> st;
        for (char ch : s) {
            if (ch == '(' || ch == '[' || ch == '{') st.push(ch);
            else {
                if (st.empty()) return false;
                char open = st.top(); st.pop();
                if ((ch == ')' && open != '(') || (ch == ']' && open != '[') || (ch == '}' && open != '{')) return false;
            }
        }
        return st.empty();
    }
};
`,
      go: `func isValid(s string) bool {
    pairs := map[rune]rune{')': '(', ']': '[', '}': '{'}
    stack := []rune{}
    for _, ch := range s {
        if open, ok := pairs[ch]; ok {
            if len(stack) == 0 || stack[len(stack)-1] != open {
                return false
            }
            stack = stack[:len(stack)-1]
        } else {
            stack = append(stack, ch)
        }
    }
    return len(stack) == 0
}
`,
    },
  },
  {
    id: 'reverse-linked-list',
    title: '206. Reverse Linked List',
    difficulty: 'Easy',
    url: 'https://leetcode.com/problems/reverse-linked-list/',
    description: 'Given the head of a singly linked list, reverse the list and return the reversed list.',
    examples: [
      { name: 'Example 1', input: 'head = [1,2,3,4,5]', output: '[5,4,3,2,1]', explanation: '' },
      { name: 'Example 2', input: 'head = [1,2]', output: '[2,1]', explanation: '' },
      { name: 'Example 3', input: 'head = []', output: '[]', explanation: '' },
    ],
    hints: [
      'Track three pointers: previous, current, and next.',
      'Reverse the next pointer of the current node, then advance all three.',
    ],
    testcase: 'head = [1,2,3,4,5]',
    expected: '[5,4,3,2,1]',
    code: {
      python3: `class Solution:
    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:
        prev = None
        curr = head
        while curr:
            nxt = curr.next
            curr.next = prev
            prev = curr
            curr = nxt
        return prev
`,
      javascript: `var reverseList = function(head) {
    let prev = null;
    let curr = head;
    while (curr) {
        const nxt = curr.next;
        curr.next = prev;
        prev = curr;
        curr = nxt;
    }
    return prev;
};
`,
      typescript: `class ListNode {
    val: number;
    next: ListNode | null;
    constructor(val?: number, next?: ListNode | null) {
        this.val = val === undefined ? 0 : val;
        this.next = next === undefined ? null : next;
    }
}

function reverseList(head: ListNode | null): ListNode | null {
    let prev: ListNode | null = null;
    let curr = head;
    while (curr) {
        const nxt = curr.next;
        curr.next = prev;
        prev = curr;
        curr = nxt;
    }
    return prev;
}
`,
      java: `class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode prev = null;
        ListNode curr = head;
        while (curr != null) {
            ListNode nxt = curr.next;
            curr.next = prev;
            prev = curr;
            curr = nxt;
        }
        return prev;
    }
}
`,
      cpp: `class Solution {
public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        ListNode* curr = head;
        while (curr) {
            ListNode* nxt = curr->next;
            curr->next = prev;
            prev = curr;
            curr = nxt;
        }
        return prev;
    }
};
`,
      go: `func reverseList(head *ListNode) *ListNode {
    var prev *ListNode
    curr := head
    for curr != nil {
        nxt := curr.Next
        curr.Next = prev
        prev = curr
        curr = nxt
    }
    return prev
}
`,
    },
  },
  {
    id: 'inorder-traversal',
    title: '94. Binary Tree Inorder Traversal',
    slug: 'binary-tree-inorder-traversal',
    difficulty: 'Easy',
    url: 'https://leetcode.com/problems/binary-tree-inorder-traversal/',
    description: 'Given the root of a binary tree, return the inorder traversal of its nodes values.',
    examples: [
      { name: 'Example 1', input: 'root = [1,null,2,3]', output: '[1,3,2]', explanation: '' },
      { name: 'Example 2', input: 'root = []', output: '[]', explanation: '' },
      { name: 'Example 3', input: 'root = [1]', output: '[1]', explanation: '' },
    ],
    hints: [
      'Inorder means left subtree, then node, then right subtree.',
      'The recursion naturally follows the stack of calls.',
    ],
    testcase: 'root = [1,null,2,3]',
    expected: '[1,3,2]',
    code: {
      python3: `class Solution:
    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:
        out = []
        def dfs(node):
            if not node:
                return
            dfs(node.left)
            out.append(node.val)
            dfs(node.right)
        dfs(root)
        return out
`,
      javascript: `var inorderTraversal = function(root) {
    const out = [];
    const dfs = (node) => {
        if (!node) return;
        dfs(node.left);
        out.push(node.val);
        dfs(node.right);
    };
    dfs(root);
    return out;
};
`,
      typescript: `class TreeNode {
    val: number;
    left: TreeNode | null;
    right: TreeNode | null;
    constructor(val?: number, left?: TreeNode | null, right?: TreeNode | null) {
        this.val = val === undefined ? 0 : val;
        this.left = left === undefined ? null : left;
        this.right = right === undefined ? null : right;
    }
}

function inorderTraversal(root: TreeNode | null): number[] {
    const out: number[] = [];
    const dfs = (node: TreeNode | null): void => {
        if (!node) return;
        dfs(node.left);
        out.push(node.val);
        dfs(node.right);
    };
    dfs(root);
    return out;
}
`,
      java: `class Solution {
    public java.util.List<Integer> inorderTraversal(TreeNode root) {
        java.util.List<Integer> out = new java.util.ArrayList<>();
        dfs(root, out);
        return out;
    }

    private void dfs(TreeNode node, java.util.List<Integer> out) {
        if (node == null) return;
        dfs(node.left, out);
        out.add(node.val);
        dfs(node.right, out);
    }
}
`,
      cpp: `class Solution {
public:
    vector<int> inorderTraversal(TreeNode* root) {
        vector<int> out;
        dfs(root, out);
        return out;
    }
private:
    void dfs(TreeNode* node, vector<int>& out) {
        if (!node) return;
        dfs(node->left, out);
        out.push_back(node->val);
        dfs(node->right, out);
    }
};
`,
      go: `func inorderTraversal(root *TreeNode) []int {
    out := []int{}
    var dfs func(node *TreeNode)
    dfs = func(node *TreeNode) {
        if node == nil { return }
        dfs(node.Left)
        out = append(out, node.Val)
        dfs(node.Right)
    }
    dfs(root)
    return out
}
`,
    },
  },
  {
    id: 'merge-two-lists',
    title: '21. Merge Two Sorted Lists',
    difficulty: 'Easy',
    url: 'https://leetcode.com/problems/merge-two-sorted-lists/',
    description: 'You are given the heads of two sorted linked lists list1 and list2. Merge the two lists into one sorted list and return its head.',
    examples: [
      { name: 'Example 1', input: 'list1 = [1,2,4], list2 = [1,3,4]', output: '[1,1,2,3,4,4]', explanation: '' },
      { name: 'Example 2', input: 'list1 = [], list2 = []', output: '[]', explanation: '' },
      { name: 'Example 3', input: 'list1 = [], list2 = [0]', output: '[0]', explanation: '' },
    ],
    hints: [
      'A dummy node removes the special case for the first element.',
      'Always attach the smaller current node, then advance that list.',
    ],
    testcase: 'list1 = [1,2,4], list2 = [1,3,4]',
    expected: '[1,1,2,3,4,4]',
    code: {
      python3: `class Solution:
    def mergeTwoLists(self, list1: Optional[ListNode], list2: Optional[ListNode]) -> Optional[ListNode]:
        dummy = ListNode()
        tail = dummy
        while list1 and list2:
            if list1.val <= list2.val:
                tail.next = list1
                list1 = list1.next
            else:
                tail.next = list2
                list2 = list2.next
            tail = tail.next
        tail.next = list1 or list2
        return dummy.next
`,
      javascript: `var mergeTwoLists = function(list1, list2) {
    const dummy = new ListNode();
    let tail = dummy;
    while (list1 && list2) {
        if (list1.val <= list2.val) {
            tail.next = list1;
            list1 = list1.next;
        } else {
            tail.next = list2;
            list2 = list2.next;
        }
        tail = tail.next;
    }
    tail.next = list1 || list2;
    return dummy.next;
};
`,
      java: `class Solution {
    public ListNode mergeTwoLists(ListNode list1, ListNode list2) {
        ListNode dummy = new ListNode();
        ListNode tail = dummy;
        while (list1 != null && list2 != null) {
            if (list1.val <= list2.val) {
                tail.next = list1;
                list1 = list1.next;
            } else {
                tail.next = list2;
                list2 = list2.next;
            }
            tail = tail.next;
        }
        tail.next = list1 != null ? list1 : list2;
        return dummy.next;
    }
}
`,
    },
  },
];

export function getExample(id) {
  return EXAMPLES.find((e) => e.id === id) || null;
}
