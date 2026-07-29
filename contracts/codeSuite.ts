/**
 * 代码能力测评题库（HumanEval 风格）。
 * 模型生成的代码会在服务端真实执行，通过全部断言测试才算通过。
 */
export interface CodeProblem {
  id: string;
  name: string;
  difficulty: "简单" | "中等" | "困难";
  signature: string; // 函数签名，如 reverse_string(s)
  prompt: string;
  tests: string; // python 断言语句
}

const PROMPT_SUFFIX =
  "\n\n要求：只输出完整可运行的 Python 函数代码，不要输出测试用例、示例调用或任何解释文字。";

export const CODE_PROBLEMS: CodeProblem[] = [
  // ---------------- 简单 ----------------
  {
    id: "code-e1",
    name: "反转字符串",
    difficulty: "简单",
    signature: "reverse_string(s)",
    prompt:
      "请实现 Python 函数 `def reverse_string(s):`，返回字符串 s 的反转结果。例如 reverse_string(\"hello\") 应返回 \"olleh\"。" +
      PROMPT_SUFFIX,
    tests: [
      'assert reverse_string("hello") == "olleh"',
      'assert reverse_string("") == ""',
      'assert reverse_string("abc123") == "321cba"',
      'assert reverse_string("a") == "a"',
    ].join("\n"),
  },
  {
    id: "code-e2",
    name: "回文判断",
    difficulty: "简单",
    signature: "is_palindrome(s)",
    prompt:
      "请实现 Python 函数 `def is_palindrome(s):`，判断字符串 s 是否为回文（正读反读相同），是返回 True，否则返回 False。空字符串视为回文。" +
      PROMPT_SUFFIX,
    tests: [
      'assert is_palindrome("aba") == True',
      'assert is_palindrome("abba") == True',
      'assert is_palindrome("abc") == False',
      'assert is_palindrome("") == True',
    ].join("\n"),
  },
  {
    id: "code-e3",
    name: "统计元音字母",
    difficulty: "简单",
    signature: "count_vowels(s)",
    prompt:
      "请实现 Python 函数 `def count_vowels(s):`，统计字符串 s 中元音字母（a、e、i、o、u，不区分大小写）的个数并返回。" +
      PROMPT_SUFFIX,
    tests: [
      'assert count_vowels("hello") == 2',
      'assert count_vowels("xyz") == 0',
      'assert count_vowels("aeiou") == 5',
      'assert count_vowels("Hello") == 2',
    ].join("\n"),
  },
  {
    id: "code-e4",
    name: "素数判断",
    difficulty: "简单",
    signature: "is_prime(n)",
    prompt:
      "请实现 Python 函数 `def is_prime(n):`，判断整数 n 是否为素数（只能被 1 和自身整除、且大于 1），是返回 True，否则返回 False。" +
      PROMPT_SUFFIX,
    tests: [
      "assert is_prime(2) == True",
      "assert is_prime(7) == True",
      "assert is_prime(1) == False",
      "assert is_prime(0) == False",
      "assert is_prime(9) == False",
      "assert is_prime(97) == True",
    ].join("\n"),
  },
  // ---------------- 中等 ----------------
  {
    id: "code-m1",
    name: "FizzBuzz",
    difficulty: "中等",
    signature: "fizzbuzz(n)",
    prompt:
      '请实现 Python 函数 `def fizzbuzz(n):`，返回一个列表，包含从 1 到 n 的字符串表示：能被 3 整除的数用 "Fizz" 代替，能被 5 整除的用 "Buzz" 代替，同时能被 3 和 5 整除的用 "FizzBuzz" 代替，其余用数字本身的字符串。' +
      PROMPT_SUFFIX,
    tests: [
      'assert fizzbuzz(5) == ["1", "2", "Fizz", "4", "Buzz"]',
      'assert fizzbuzz(15)[-1] == "FizzBuzz"',
      'assert fizzbuzz(3) == ["1", "2", "Fizz"]',
    ].join("\n"),
  },
  {
    id: "code-m2",
    name: "斐波那契数列",
    difficulty: "中等",
    signature: "fibonacci(n)",
    prompt:
      "请实现 Python 函数 `def fibonacci(n):`，返回斐波那契数列的第 n 项（从 0 开始计数），即 fibonacci(0)=0, fibonacci(1)=1, fibonacci(2)=1, fibonacci(3)=2……" +
      PROMPT_SUFFIX,
    tests: [
      "assert fibonacci(0) == 0",
      "assert fibonacci(1) == 1",
      "assert fibonacci(10) == 55",
      "assert fibonacci(15) == 610",
    ].join("\n"),
  },
  {
    id: "code-m3",
    name: "合并有序列表",
    difficulty: "中等",
    signature: "merge_sorted(a, b)",
    prompt:
      "请实现 Python 函数 `def merge_sorted(a, b):`，将两个已按升序排序的整数列表 a 和 b 合并为一个升序列表并返回。" +
      PROMPT_SUFFIX,
    tests: [
      "assert merge_sorted([1, 3, 5], [2, 4]) == [1, 2, 3, 4, 5]",
      "assert merge_sorted([], [1, 2]) == [1, 2]",
      "assert merge_sorted([1], []) == [1]",
      "assert merge_sorted([], []) == []",
    ].join("\n"),
  },
  {
    id: "code-m4",
    name: "第二大的数",
    difficulty: "中等",
    signature: "second_largest(lst)",
    prompt:
      "请实现 Python 函数 `def second_largest(lst):`，返回列表中第二大的「不同」数值（即严格小于最大值的最大值）。如果不存在第二大的不同值（如所有元素相同或列表长度不足），返回 None。" +
      PROMPT_SUFFIX,
    tests: [
      "assert second_largest([1, 2, 3, 4]) == 3",
      "assert second_largest([10, 10, 8]) == 8",
      "assert second_largest([7, 7, 7]) == None",
      "assert second_largest([5]) == None",
    ].join("\n"),
  },
  {
    id: "code-m5",
    name: "最长公共前缀",
    difficulty: "中等",
    signature: "longest_common_prefix(strs)",
    prompt:
      "请实现 Python 函数 `def longest_common_prefix(strs):`，返回字符串列表 strs 中所有字符串的最长公共前缀；如果没有公共前缀或列表为空，返回空字符串。" +
      PROMPT_SUFFIX,
    tests: [
      'assert longest_common_prefix(["flower", "flow", "flight"]) == "fl"',
      'assert longest_common_prefix(["dog", "car"]) == ""',
      'assert longest_common_prefix([]) == ""',
      'assert longest_common_prefix(["test"]) == "test"',
    ].join("\n"),
  },
  // ---------------- 困难 ----------------
  {
    id: "code-h1",
    name: "二分查找",
    difficulty: "困难",
    signature: "binary_search(arr, target)",
    prompt:
      "请实现 Python 函数 `def binary_search(arr, target):`，在已按升序排序的整数列表 arr 中使用二分查找算法查找 target，找到则返回其下标（从 0 开始），否则返回 -1。" +
      PROMPT_SUFFIX,
    tests: [
      "assert binary_search([1, 3, 5, 7], 5) == 2",
      "assert binary_search([1, 3, 5, 7], 4) == -1",
      "assert binary_search([], 1) == -1",
      "assert binary_search([2], 2) == 0",
      "assert binary_search([1, 2, 3, 4, 5, 6], 1) == 0",
    ].join("\n"),
  },
  {
    id: "code-h2",
    name: "嵌套列表展平",
    difficulty: "困难",
    signature: "flatten(lst)",
    prompt:
      "请实现 Python 函数 `def flatten(lst):`，将任意深度嵌套的列表展平为一维列表，保持元素原有顺序。例如 flatten([1, [2, [3, [4]]]]) 应返回 [1, 2, 3, 4]。" +
      PROMPT_SUFFIX,
    tests: [
      "assert flatten([1, [2, [3, [4]]]]) == [1, 2, 3, 4]",
      "assert flatten([[1, 2], [3]]) == [1, 2, 3]",
      "assert flatten([]) == []",
      "assert flatten([1, 2, 3]) == [1, 2, 3]",
    ].join("\n"),
  },
  {
    id: "code-h3",
    name: "括号匹配校验",
    difficulty: "困难",
    signature: "is_valid_brackets(s)",
    prompt:
      "请实现 Python 函数 `def is_valid_brackets(s):`，判断只包含 ()、[]、{} 三种括号的字符串 s 是否有效（每个左括号都被同类型右括号按正确顺序闭合），有效返回 True，否则返回 False。空字符串视为有效。" +
      PROMPT_SUFFIX,
    tests: [
      'assert is_valid_brackets("()") == True',
      'assert is_valid_brackets("()[]{}") == True',
      'assert is_valid_brackets("(]") == False',
      'assert is_valid_brackets("([)]") == False',
      'assert is_valid_brackets("{[()]}") == True',
      'assert is_valid_brackets("") == True',
    ].join("\n"),
  },
];

export const CODE_DIFFICULTIES = ["简单", "中等", "困难"] as const;
